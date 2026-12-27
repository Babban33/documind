import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Citation } from '../../shared/domain/answer';
import type { Database } from '../db/database';
import { chunks, citations, segments } from '../db/schema';
import type { Evidence } from './evidence';

/** Below this certainty of text recognition, a person should compare the text with the image. */
const lowConfidence = 70;

/** Stores the passages that an answer refers to, with their text and version. */
export function saveCitations(
  db: Pick<Database, 'select' | 'insert'>,
  messageId: number,
  cited: Evidence[],
): void {
  for (const [index, passage] of cited.entries()) {
    const { chunkId, documentId, documentName, folderPath, versionNumber, location, text } =
      passage;
    const source = db
      .select({
        versionId: chunks.versionId,
        start: chunks.start,
        end: chunks.end,
        boxes: segments.boxes,
      })
      .from(chunks)
      .innerJoin(segments, eq(segments.id, chunks.segmentId))
      // The document can have been removed or changed while the answer was written.
      .where(and(eq(chunks.id, chunkId), eq(chunks.documentId, documentId)))
      .get();
    const recognised = (source?.boxes ?? []).filter(
      (box) =>
        box.confidence !== undefined &&
        box.end > (source?.start ?? 0) &&
        box.start < (source?.end ?? 0),
    );
    const total = recognised.reduce((sum, { confidence = 0 }) => sum + confidence, 0);
    db.insert(citations)
      .values({
        messageId,
        number: index + 1,
        documentId: source ? documentId : null,
        versionId: source?.versionId ?? null,
        documentName,
        folderPath,
        versionNumber,
        location,
        excerpt: text,
        confidence: recognised.length > 0 ? total / recognised.length : null,
      })
      .run();
  }
}

/** Finds the citations of messages, in the order of their numbers. */
export function loadCitations(db: Database, messageIds: number[]): Map<number, Citation[]> {
  const rows = db
    .select()
    .from(citations)
    .where(inArray(citations.messageId, messageIds))
    .orderBy(asc(citations.messageId), asc(citations.number))
    .all();
  const byMessage = new Map<number, Citation[]>();
  for (const { messageId, number, confidence, documentId, ...row } of rows) {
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
    };
    byMessage.set(messageId, [...(byMessage.get(messageId) ?? []), citation]);
  }
  return byMessage;
}
