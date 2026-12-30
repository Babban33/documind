import { type SQL, sql } from 'drizzle-orm';
import type { DocumentFilter } from '../../shared/domain/library';
import type { Database } from '../db/database';
import { documents } from '../db/schema';
import { matchesFilter } from '../library/library';
import { toKeywordQuery } from './keyword-query';

// Characters that never appear in stored text, because extraction removes them.
const matchStart = '\u0001';
const matchEnd = '\u0002';

/** Passages of documents that match a filter. */
export function chunksWhere(filter: DocumentFilter): SQL {
  const condition = matchesFilter(filter);
  if (!condition) return sql`1`;
  return sql`chunks.document_id IN (SELECT ${documents.id} FROM ${documents} WHERE ${condition})`;
}

/** Finds passages by their words. SQLite keeps this index in step with the passages. */
export class KeywordIndex {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns the numbers of the best passages, best first. */
  search(input: string, filter: DocumentFilter, limit: number): number[] {
    const query = toKeywordQuery(input);
    if (!query) return [];
    return this.#db
      .all<{ id: number }>(
        sql`
        SELECT chunks.id AS id FROM chunks_fts JOIN chunks ON chunks.id = chunks_fts.rowid
        WHERE chunks_fts MATCH ${query} AND ${chunksWhere(filter)}
        ORDER BY bm25(chunks_fts), chunks.id LIMIT ${limit}`,
      )
      .map(({ id }) => id);
  }

  /** Finds the words of a query in the text of some passages. */
  matches(input: string, chunkIds: number[]): Map<number, { start: number; end: number }[]> {
    const query = toKeywordQuery(input);
    if (!query || chunkIds.length === 0) return new Map();
    const rows = this.#db.all<{ id: number; marked: string }>(sql`
      SELECT rowid AS id, highlight(chunks_fts, 0, ${matchStart}, ${matchEnd}) AS marked
      FROM chunks_fts WHERE chunks_fts MATCH ${query}
      AND rowid IN (SELECT value FROM json_each(${JSON.stringify(chunkIds)}))`);
    return new Map(rows.map(({ id, marked }) => [id, readMarks(marked)]));
  }
}

function readMarks(marked: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let removed = 0;
  let start = 0;
  for (let position = 0; position < marked.length; position += 1) {
    if (marked[position] === matchStart) {
      start = position - removed;
      removed += 1;
    } else if (marked[position] === matchEnd) {
      ranges.push({ start, end: position - removed });
      removed += 1;
    }
  }
  return ranges;
}
