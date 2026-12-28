import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Citation } from '../../shared/domain/answer';
import type { StoredCitation } from '../../shared/domain/summaries';
import type { Database } from '../db/database';
import { chunks, citations, documents, documentVersions, segments } from '../db/schema';
import type { Evidence } from './evidence';

/** Below this certainty of text recognition, a person should compare the text with the image. */
const lowConfidence = 70;

/**
 * Finds the document, version and certainty of a passage. The document can have been removed or
 * changed while the model was writing.
 */
function trace(db: Pick<Database, 'select'>, { chunkId, documentId, versionNumber }: Evidence) {
  const version = db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(
      and(eq(documentVersions.documentId, documentId), eq(documentVersions.number, versionNumber)),
    )
    .get();
  const chunk = db
    .select({ start: chunks.start, end: chunks.end, boxes: segments.boxes })
    .from(chunks)
    .innerJoin(segments, eq(segments.id, chunks.segmentId))
    .where(and(eq(chunks.id, chunkId), eq(chunks.documentId, documentId)))
    .get();
  const recognised = (chunk?.boxes ?? []).filter(
    (box) =>
      box.confidence !== undefined &&
      box.end > (chunk?.start ?? 0) &&
      box.start < (chunk?.end ?? 0),
  );
  const total = recognised.reduce((sum, { confidence = 0 }) => sum + confidence, 0);
  return {
    documentId: version ? documentId : null,
    versionId: version?.id ?? null,
    confidence: recognised.length > 0 ? total / recognised.length : null,
  };
}

/** Stores the passages that an answer refers to, with their text and version. */
export function saveCitations(
  db: Pick<Database, 'select' | 'insert'>,
  messageId: number,
  cited: Evidence[],
): void {
  for (const [index, passage] of cited.entries()) {
    const { documentName, folderPath, versionNumber, location, text } = passage;
    db.insert(citations)
      .values({
        messageId,
        number: index + 1,
        ...trace(db, passage),
        documentName,
        folderPath,
        versionNumber,
        location,
        excerpt: text,
      })
      .run();
  }
}

/** Describes the passages for a text that keeps its citations itself. */
export function toStoredCitations(
  db: Pick<Database, 'select'>,
  cited: Evidence[],
): StoredCitation[] {
  return cited.map((passage, index) => ({ number: index + 1, ...toStoredSource(db, passage) }));
}

/** Describes one passage with its text and version. */
export function toStoredSource(
  db: Pick<Database, 'select'>,
  passage: Evidence,
): Omit<StoredCitation, 'number'> {
  const { documentName, folderPath, versionNumber, location, text } = passage;
  const { documentId, confidence } = trace(db, passage);
  return {
    documentId,
    documentName,
    folderPath,
    versionNumber,
    location,
    excerpt: text,
    lowConfidence: confidence !== null && confidence < lowConfidence,
  };
}

/** Finds the citations of messages, in the order of their numbers. */
export function loadCitations(db: Database, messageIds: number[]): Map<number, Citation[]> {
  const rows = db
    .select({
      citation: citations,
      isOutdated: sql<number>`coalesce(${documentVersions.number} > ${citations.versionNumber}, 0)`,
    })
    .from(citations)
    .leftJoin(documents, eq(documents.id, citations.documentId))
    .leftJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
    .where(inArray(citations.messageId, messageIds))
    .orderBy(asc(citations.messageId), asc(citations.number))
    .all();
  const byMessage = new Map<number, Citation[]>();
  for (const { citation: row, isOutdated } of rows) {
    const { messageId, number, confidence, documentId } = row;
    const { documentName, folderPath, versionNumber, location, excerpt } = row;
    const citation: Citation = {
      number,
      documentId,
      documentName,
      folderPath,
      versionNumber,
      location,
      excerpt,
      lowConfidence: confidence !== null && confidence < lowConfidence,
      isOutdated: isOutdated === 1,
    };
    byMessage.set(messageId, [...(byMessage.get(messageId) ?? []), citation]);
  }
  return byMessage;
}

export function isCited(db: Database, documentId: number): boolean {
  const where = eq(citations.documentId, documentId);
  return db.select({ id: citations.id }).from(citations).where(where).get() !== undefined;
}
