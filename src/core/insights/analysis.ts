import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/database';
import {
  chunks,
  documentAnalyses,
  documents,
  documentTerms,
  entities,
  fingerprints,
  segments,
  sharedTexts,
} from '../db/schema';
import type { JobHandler, JobQueue } from '../jobs/queue';
import { fingerprintOf, measureOverlap, type Overlap } from './similarity';
import { findValues, keyOf } from './value-rules';
import { findTerms, readWords, type WordList } from './words';

/** About 500 pages. The rest of a longer document is not compared with others. */
const mostWords = 200_000;
const termsToKeep = 150;
/** Documents with the most phrases in common are compared word for word. */
const mostToCompare = 50;
/** Less is nothing that a person would look for, such as a letterhead. */
const leastWords = 30;
const leastShare = 0.1;

const pause = () => new Promise((resolve) => setImmediate(resolve));

interface AnalysisOptions {
  db: Database;
  queue: () => JobQueue;
}

export function readDocumentWords(db: Database, versionId: number): WordList {
  const texts = db
    .select({ text: segments.text })
    .from(segments)
    .where(eq(segments.versionId, versionId))
    .orderBy(asc(segments.ordinal))
    .all();
  return readWords(
    texts.map(({ text }) => text),
    mostWords,
  );
}

/**
 * Finds out without a model what each document is about, which values it contains and which text it
 * shares with others.
 */
export class Analysis {
  readonly #options: AnalysisOptions;

  constructor(options: AnalysisOptions) {
    this.#options = options;
  }

  /** Call this when the passages of a document changed. */
  add(documentId: number, versionId: number): void {
    const { db, queue } = this.#options;
    db.delete(documentAnalyses).where(eq(documentAnalyses.documentId, documentId)).run();
    const key = `analyse:${versionId}:${Date.now()}`;
    queue().add({ kind: 'analyse', key, documentId, payload: { versionId } });
  }

  /** Repeats work that failed or was stopped, and does it for documents from before it existed. */
  update(): void {
    const { db, queue } = this.#options;
    const missing = db
      .select({ documentId: documents.id, versionId: documents.currentVersionId })
      .from(documents)
      .leftJoin(documentAnalyses, eq(documentAnalyses.documentId, documents.id))
      .where(
        sql`${documents.currentVersionId} IS NOT NULL
          AND ${documentAnalyses.versionId} IS NOT ${documents.currentVersionId}
          AND NOT EXISTS (SELECT 1 FROM jobs WHERE jobs.document_id = ${documents.id}
            AND jobs.kind = 'analyse' AND jobs.status IN ('queued', 'running'))`,
      )
      .all();
    for (const { documentId, versionId } of missing) {
      queue().add({
        kind: 'analyse',
        key: `analyse:${versionId}`,
        documentId,
        payload: { versionId },
      });
    }
  }

  readonly job: JobHandler = {
    lane: 'analysis',
    run: async (job, { signal, progress }) => {
      const documentId = job.documentId ?? 0;
      const versionId = Number(job.payload['versionId']);
      const { db } = this.#options;
      const isCurrent = () =>
        db
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.id, documentId), eq(documents.currentVersionId, versionId)))
          .get() !== undefined;
      if (!isCurrent()) return;

      const words = readDocumentWords(db, versionId);
      const fingerprint = fingerprintOf(words);
      await pause();
      const terms = this.#findTerms(versionId);
      await pause();
      const values = await this.#findValues(documentId, versionId, signal);
      signal.throwIfAborted();
      progress(0.3);

      const overlaps = new Map<number, Overlap>();
      db.transaction((tx) => {
        tx.delete(fingerprints).where(eq(fingerprints.documentId, documentId)).run();
        for (const hash of fingerprint) tx.insert(fingerprints).values({ hash, documentId }).run();
        tx.delete(documentTerms).where(eq(documentTerms.documentId, documentId)).run();
        for (const { key: term, label, count } of terms) {
          tx.insert(documentTerms).values({ term, documentId, label, count }).run();
        }
      });
      const similar = this.#findSimilar(documentId);
      for (const [index, other] of similar.entries()) {
        await pause();
        signal.throwIfAborted();
        const overlap = measureOverlap(words, readDocumentWords(db, other.versionId));
        const isEnough =
          overlap.words >= leastWords ||
          (overlap.words > 0 && Math.max(overlap.firstShare, overlap.secondShare) >= leastShare);
        if (isEnough) overlaps.set(other.documentId, overlap);
        progress(0.3 + (0.7 * (index + 1)) / similar.length);
      }

      db.transaction((tx) => {
        // The document can have changed in the meantime. Then another job is waiting.
        if (!isCurrent()) return;
        tx.delete(sharedTexts)
          .where(
            sql`${sharedTexts.firstId} = ${documentId} OR ${sharedTexts.secondId} = ${documentId}`,
          )
          .run();
        for (const [otherId, { words: count, firstShare, secondShare }] of overlaps) {
          const isFirst = documentId < otherId;
          tx.insert(sharedTexts)
            .values({
              firstId: isFirst ? documentId : otherId,
              secondId: isFirst ? otherId : documentId,
              words: count,
              firstShare: isFirst ? firstShare : secondShare,
              secondShare: isFirst ? secondShare : firstShare,
            })
            .run();
        }
        tx.delete(entities).where(eq(entities.documentId, documentId)).run();
        for (const value of values) tx.insert(entities).values(value).run();
        tx.insert(documentAnalyses)
          .values({ documentId, versionId })
          .onConflictDoUpdate({
            target: documentAnalyses.documentId,
            set: { versionId, createdAt: new Date(), namesRead: 0, hasNames: false },
          })
          .run();
      });
    },
  };

  #findTerms(versionId: number) {
    const rows = this.#options.db
      .select({ text: segments.text })
      .from(segments)
      .where(eq(segments.versionId, versionId))
      .all();
    return findTerms(
      rows.map(({ text }) => text),
      termsToKeep,
    );
  }

  async #findValues(documentId: number, versionId: number, signal: AbortSignal) {
    const passages = this.#options.db
      .select({ id: chunks.id, text: chunks.text, location: chunks.location })
      .from(chunks)
      .where(eq(chunks.versionId, versionId))
      .orderBy(asc(chunks.ordinal))
      .all();
    const rows: (typeof entities.$inferInsert)[] = [];
    for (const [index, { id: chunkId, text, location }] of passages.entries()) {
      const known = new Set<string>();
      for (const value of findValues(text, location.kind === 'cells')) {
        const key = keyOf(value);
        if (known.has(`${value.kind} ${key}`)) continue;
        known.add(`${value.kind} ${key}`);
        rows.push({ ...value, key, versionId, documentId, chunkId });
      }
      if (index % 100 === 99) {
        await pause();
        signal.throwIfAborted();
      }
    }
    return rows;
  }

  /** The documents that share the most phrases with this one. */
  #findSimilar(documentId: number): { documentId: number; versionId: number }[] {
    return this.#options.db.all(sql`
      SELECT other.document_id AS documentId, documents.current_version_id AS versionId
      FROM fingerprints mine
      JOIN fingerprints other ON other.hash = mine.hash AND other.document_id <> mine.document_id
      JOIN documents ON documents.id = other.document_id
      WHERE mine.document_id = ${documentId} AND documents.current_version_id IS NOT NULL
      GROUP BY other.document_id ORDER BY count(*) DESC, other.document_id LIMIT ${mostToCompare}`);
  }
}
