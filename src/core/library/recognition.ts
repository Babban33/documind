import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { RpcPeer } from '../../node-shared/rpc';
import type { LanguageFile, ParserService } from '../../node-shared/services';
import type { DocumentType } from '../../shared/domain/documents';
import { AppError } from '../../shared/errors';
import type { ContentStore } from '../db/content-store';
import type { Database } from '../db/database';
import { documents, documentVersions, segments } from '../db/schema';
import type { Job, JobContext, JobHandler } from '../jobs/queue';

export interface RecognitionOptions {
  db: Database;
  store: ContentStore;
  languages: () => Promise<LanguageFile[]>;
  reader: {
    get: () => Promise<RpcPeer<ParserService>>;
    stop: () => Promise<void>;
  };
  /** Called when all pages of a version were read. */
  onRecognised: (documentId: number, versionId: number) => void;
  onPageFailed: (error: unknown) => void;
  pageLimitMs?: number;
  idleLimitMs?: number;
}

const attemptsForPage = 2;

/** Reads the text in images and scanned pages. */
export class Recognition {
  readonly #options: RecognitionOptions;
  #idleTimer: NodeJS.Timeout | undefined;

  constructor(options: RecognitionOptions) {
    this.#options = options;
  }

  readonly job: JobHandler = {
    lane: 'recognise',
    run: (job, context) => this.#run(job, context),
    onEnd: (job, status, code) => {
      // A document that also has digital text stays usable without its scanned pages.
      this.#options.db
        .update(documents)
        .set({ status, errorCode: code ?? null })
        .where(and(eq(documents.id, job.documentId ?? 0), eq(documents.status, 'imported')))
        .run();
    },
  };

  async #run(job: Job, { signal, progress }: JobContext): Promise<void> {
    const { db, store, onRecognised, onPageFailed } = this.#options;
    const versionId = Number(job.payload['versionId']);
    const pages = job.payload['pages'] as number[];
    const found = db
      .select({ hash: documentVersions.blobHash, id: documents.id, type: documents.type })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(eq(documentVersions.id, versionId))
      .get();
    if (!found) return;
    const { id: documentId, type } = found;
    const path = store.pathOf(found.hash);

    clearTimeout(this.#idleTimer);
    const known = this.#earlierPages(documentId, versionId);
    let failed = 0;
    let lastError: unknown;
    try {
      for (const [index, page] of pages.entries()) {
        signal.throwIfAborted();
        const segment = db
          .select({ id: segments.id, boxes: segments.boxes })
          .from(segments)
          .where(
            and(
              eq(segments.versionId, versionId),
              type === 'pdf'
                ? sql`json_extract(${segments.location}, '$.page') = ${page}`
                : undefined,
            ),
          )
          .get();
        // Pages that were read before an interruption have boxes.
        if (segment && !segment.boxes?.some(({ confidence }) => confidence !== undefined)) {
          try {
            const input = { path, type, page, known: [...known.keys()] };
            const { pictureHash, result } = await this.#readPage(input, signal);
            const content = result ?? this.#contentOf(known.get(pictureHash));
            db.update(segments)
              .set({ ...content, pictureHash })
              .where(eq(segments.id, segment.id))
              .run();
          } catch (error) {
            signal.throwIfAborted();
            // One bad page must not stop the others.
            failed += 1;
            lastError = error;
            onPageFailed(error);
          }
        }
        progress((index + 1) / pages.length);
      }
    } finally {
      this.#idleTimer = setTimeout(
        () => void this.#options.reader.stop(),
        this.#options.idleLimitMs ?? 60_000,
      );
      this.#idleTimer.unref();
    }
    if (failed === pages.length) throw lastError;

    db.transaction((tx) => {
      tx.update(documentVersions)
        .set(this.#measure(versionId))
        .where(eq(documentVersions.id, versionId))
        .run();
      tx.update(documents)
        .set({ status: 'extracted', errorCode: null, updatedAt: new Date() })
        .where(eq(documents.id, documentId))
        .run();
      onRecognised(documentId, versionId);
    });
  }

  /** Pages of other versions by their picture, so that only changed ones are read again. */
  #earlierPages(documentId: number, versionId: number): Map<string, number> {
    const rows = this.#options.db
      .select({ id: segments.id, hash: segments.pictureHash })
      .from(segments)
      .innerJoin(documentVersions, eq(documentVersions.id, segments.versionId))
      .where(
        and(
          eq(documentVersions.documentId, documentId),
          ne(documentVersions.id, versionId),
          isNotNull(segments.pictureHash),
        ),
      )
      .all();
    return new Map(rows.map(({ id, hash }) => [hash ?? '', id]));
  }

  #contentOf(segmentId: number | undefined) {
    const row = this.#options.db
      .select({ text: segments.text, boxes: segments.boxes })
      .from(segments)
      .where(eq(segments.id, segmentId ?? 0))
      .get();
    if (!row) throw new AppError('INTERNAL');
    return row;
  }

  async #readPage(
    input: { path: string; type: DocumentType; page: number; known: string[] },
    signal: AbortSignal,
  ) {
    const { reader } = this.#options;
    const languages = await this.#options.languages();
    for (let attempt = 1; ; attempt += 1) {
      const process = await reader.get();
      let timedOut = false;
      const stop = () => void reader.stop();
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, this.#options.pageLimitMs ?? 180_000);
      // The engine cannot be interrupted, so stopping means ending its process.
      signal.addEventListener('abort', stop, { once: true });
      try {
        return await process.call('recognise', { ...input, languages });
      } catch (error) {
        signal.throwIfAborted();
        if (timedOut) throw new AppError('TIMED_OUT');
        const crashed = error instanceof AppError && error.code === 'UNAVAILABLE';
        if (!crashed || attempt >= attemptsForPage) throw error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
      }
    }
  }

  /** Counts the characters, and averages the confidence over all recognised ones. */
  #measure(versionId: number) {
    let characterCount = 0;
    let recognised = 0;
    let total = 0;
    const rows = this.#options.db
      .select({ text: segments.text, boxes: segments.boxes })
      .from(segments)
      .where(eq(segments.versionId, versionId))
      .all();
    for (const { text, boxes } of rows) {
      characterCount += text.length;
      for (const { start, end, confidence } of boxes ?? []) {
        if (confidence === undefined) continue;
        recognised += end - start;
        total += confidence * (end - start);
      }
    }
    return { characterCount, ocrConfidence: recognised > 0 ? total / recognised : null };
  }
}
