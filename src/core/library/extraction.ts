import { and, eq } from 'drizzle-orm';
import { parserNames, type ParserName, type ParserService } from '../../node-shared/services';
import type { RpcPeer } from '../../node-shared/rpc';
import type { ExtractionPart, ExtractionResult } from '../../shared/domain/extraction';
import { AppError } from '../../shared/errors';
import type { ContentStore } from '../db/content-store';
import type { Database } from '../db/database';
import { dataRows, dataTables, documents, documentVersions, segments } from '../db/schema';
import { type Job, type JobContext, type JobHandler, maximumAttempts } from '../jobs/queue';

/** The part of `Workers` that extraction needs. */
export interface ParserPool {
  get: (name: ParserName) => Promise<RpcPeer<ParserService>>;
  stop: (name: ParserName) => Promise<void>;
}

export interface ExtractionOptions {
  db: Database;
  store: ContentStore;
  parsers: ParserPool;
  /** Called when the text of a version is stored. */
  onExtracted: (documentId: number, versionId: number, result: ExtractionResult) => void;
  /** A parser that reports nothing for this long is stopped. */
  silenceLimitMs?: number;
  cancelLimitMs?: number;
}

/** Reads documents in separate processes, so that a damaged file cannot harm the application. */
export class Extraction {
  readonly #options: ExtractionOptions;
  readonly #busy = new Set<ParserName>();

  constructor(options: ExtractionOptions) {
    this.#options = options;
  }

  readonly job: JobHandler = {
    lane: 'parse',
    run: (job, context) => this.#extract(job, context),
    onEnd: (job, status, code) => {
      if (job.documentId === null) return;
      this.#options.db
        .update(documents)
        .set({ status, errorCode: code ?? null })
        .where(eq(documents.id, job.documentId))
        .run();
    },
  };

  async #extract(job: Job, { signal, progress }: JobContext): Promise<void> {
    const { db, store, onExtracted } = this.#options;
    const found = db
      .select({ document: documents, version: documentVersions })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documentVersions.id, Number(job.payload['versionId'])),
          eq(documents.id, job.documentId ?? 0),
        ),
      )
      .get();
    if (!found) return;
    const { document, version } = found;

    // An earlier attempt may have stored a part of the result.
    db.transaction((tx) => {
      tx.delete(segments).where(eq(segments.versionId, version.id)).run();
      tx.delete(dataTables).where(eq(dataTables.versionId, version.id)).run();
    });
    const parts = new PartStore(db, version.id);

    const name = parserNames.find((parser) => !this.#busy.has(parser));
    if (!name) throw new AppError('UNAVAILABLE');
    this.#busy.add(name);
    let result: ExtractionResult;
    try {
      result = await this.#read(
        name,
        { path: store.pathOf(version.blobHash), name: document.name, type: document.type },
        signal,
        (part) => {
          parts.add(part);
          progress(part.progress);
        },
      );
    } catch (error) {
      // A file that stops its parser every time is damaged, even if the parser cannot say so.
      const crashed = error instanceof AppError && error.code === 'UNAVAILABLE';
      if (crashed && job.attempts >= maximumAttempts) throw new AppError('FILE_DAMAGED');
      throw error;
    } finally {
      this.#busy.delete(name);
    }
    signal.throwIfAborted();

    db.transaction((tx) => {
      tx.update(documentVersions)
        .set({ unitCount: result.unitCount, characterCount: parts.characterCount })
        .where(eq(documentVersions.id, version.id))
        .run();
      tx.update(documents)
        .set({
          // A document that is only pictures has nothing to show before text recognition.
          status:
            result.pagesToRecognise.length > 0 && parts.characterCount === 0
              ? 'imported'
              : 'extracted',
          errorCode: null,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, document.id))
        .run();
      onExtracted(document.id, version.id, result);
    });
  }

  /** Runs one parser request, and stops the process if it no longer reacts. */
  async #read(
    name: ParserName,
    input: ParserService['extract']['input'],
    signal: AbortSignal,
    onPart: (part: ExtractionPart) => void,
  ): Promise<ExtractionResult> {
    const { parsers, silenceLimitMs = 120_000, cancelLimitMs = 3000 } = this.#options;
    const parser = await parsers.get(name);
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    const stopAfter = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = !signal.aborted;
        void parsers.stop(name);
      }, delay);
    };
    const onAbort = () => stopAfter(cancelLimitMs);
    signal.addEventListener('abort', onAbort, { once: true });
    stopAfter(silenceLimitMs);
    try {
      return await parser.call('extract', input, {
        signal,
        onEvent: (part) => {
          if (signal.aborted) return;
          stopAfter(silenceLimitMs);
          onPart(part);
        },
      });
    } catch (error) {
      if (timedOut) throw new AppError('TIMED_OUT');
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/** Stores the parts of one version as they arrive, so that large files do not fill the memory. */
class PartStore {
  readonly #db: Database;
  readonly #versionId: number;
  #segments = 0;
  #tables = 0;
  #tableId = 0;
  #rows = 0;
  characterCount = 0;

  constructor(db: Database, versionId: number) {
    this.#db = db;
    this.#versionId = versionId;
  }

  add({ segments: newSegments = [], table, rows = [] }: ExtractionPart): void {
    const versionId = this.#versionId;
    this.#db.transaction((tx) => {
      for (const { text, location, boxes } of newSegments) {
        const ordinal = this.#segments++;
        this.characterCount += text.length;
        tx.insert(segments)
          .values({ versionId, ordinal, text, location, boxes: boxes ?? null })
          .run();
      }
      if (table) {
        const values = { ...table, versionId, ordinal: this.#tables++, rowCount: 0 };
        this.#tableId = tx
          .insert(dataTables)
          .values(values)
          .returning({ id: dataTables.id })
          .get().id;
        this.#rows = 0;
      }
      if (rows.length === 0) return;
      for (const row of rows) {
        tx.insert(dataRows)
          .values({ tableId: this.#tableId, position: this.#rows++, ...row })
          .run();
      }
      tx.update(dataTables)
        .set({ rowCount: this.#rows })
        .where(eq(dataTables.id, this.#tableId))
        .run();
    });
  }
}
