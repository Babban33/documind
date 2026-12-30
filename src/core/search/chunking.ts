import { and, asc, count, eq, gt } from 'drizzle-orm';
import type { Database } from '../db/database';
import { chunks, documents, documentVersions, segments } from '../db/schema';
import type { Job, JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { chunkSegment } from './chunker';

const segmentsAtOnce = 50;

interface ChunkingOptions {
  db: Database;
  queue: () => JobQueue;
  /** Called in the transaction that makes the passages of a version searchable. */
  onChunked: (documentId: number, versionId: number) => void;
}

/** Divides the text of documents into passages, which are the unit of search. */
export class Chunking {
  readonly #options: ChunkingOptions;

  constructor(options: ChunkingOptions) {
    this.#options = options;
  }

  /** The reason keeps work apart that is needed for the digital and for the recognised text. */
  add(documentId: number, versionId: number, reason: 'extracted' | 'recognised'): void {
    const key = `chunk:${versionId}:${reason}`;
    this.#options.queue().add({ kind: 'chunk', key, documentId, payload: { versionId } });
  }

  readonly job: JobHandler = {
    lane: 'chunk',
    run: (job, context) => this.#run(job, context),
    onEnd: (job, status, code) => {
      this.#options.db
        .update(documents)
        .set({ status, errorCode: code ?? null })
        .where(eq(documents.id, job.documentId ?? 0))
        .run();
    },
  };

  async #run(job: Job, { signal, progress }: JobContext): Promise<void> {
    const { db, onChunked } = this.#options;
    const documentId = job.documentId ?? 0;
    const versionId = Number(job.payload['versionId']);
    if (this.#isOutdated(documentId, versionId)) return;

    const total =
      db.select({ value: count() }).from(segments).where(eq(segments.versionId, versionId)).get()
        ?.value ?? 0;
    const rows: (typeof chunks.$inferInsert)[] = [];
    let last = -1;
    for (;;) {
      const batch = db
        .select()
        .from(segments)
        .where(and(eq(segments.versionId, versionId), gt(segments.ordinal, last)))
        .orderBy(asc(segments.ordinal))
        .limit(segmentsAtOnce)
        .all();
      for (const { id: segmentId, text, location } of batch) {
        for (const chunk of chunkSegment({ text, location })) {
          rows.push({ ...chunk, versionId, documentId, segmentId, ordinal: rows.length });
        }
      }
      last = batch.at(-1)?.ordinal ?? last;
      if (batch.length < segmentsAtOnce) break;
      progress((last + 1) / total);
      // Lets other requests and a cancellation arrive.
      await new Promise((resolve) => setImmediate(resolve));
      signal.throwIfAborted();
    }

    db.transaction((tx) => {
      // Search changes from the old version to the new one in a single step.
      tx.delete(chunks).where(eq(chunks.documentId, documentId)).run();
      for (const row of rows) tx.insert(chunks).values(row).run();
      tx.update(documents)
        .set({ currentVersionId: versionId, status: 'chunked', errorCode: null })
        .where(eq(documents.id, documentId))
        .run();
      onChunked(documentId, versionId);
    });
  }

  /** Slow work on an old version must not replace a newer one. */
  #isOutdated(documentId: number, versionId: number): boolean {
    const { db } = this.#options;
    const numberOf = (id: number) =>
      db
        .select({ number: documentVersions.number })
        .from(documentVersions)
        .where(eq(documentVersions.id, id))
        .get()?.number;
    const document = db.select().from(documents).where(eq(documents.id, documentId)).get();
    const number = numberOf(versionId);
    if (!document || number === undefined) return true;
    return (
      document.currentVersionId !== null && (numberOf(document.currentVersionId) ?? 0) > number
    );
  }
}
