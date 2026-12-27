import { eq, inArray } from 'drizzle-orm';
import type { DocumentFilter } from '../../shared/domain/library';
import type { SearchResult } from '../../shared/domain/search';
import type { Database } from '../db/database';
import { chunks, documents, documentVersions } from '../db/schema';
import type { Library } from '../library/library';
import type { KeywordIndex } from './keyword-index';

interface SearchOptions {
  db: Database;
  library: Library;
  keywords: KeywordIndex;
}

export interface SearchRequest {
  query: string;
  filter: DocumentFilter;
  limit: number;
}

/** Finds passages in the current versions of all documents. */
export class Search {
  readonly #options: SearchOptions;

  constructor(options: SearchOptions) {
    this.#options = options;
  }

  run({ query, filter, limit }: SearchRequest): SearchResult[] {
    return this.#describe(query, this.#options.keywords.search(query, filter, limit));
  }

  /** Adds the text and source of each passage, and keeps the order. */
  #describe(query: string, chunkIds: number[]): SearchResult[] {
    const { db, library, keywords } = this.#options;
    const matches = keywords.matches(query, chunkIds);
    const paths = library.folderPaths();
    const rows = db
      .select({
        chunkId: chunks.id,
        documentId: documents.id,
        documentName: documents.name,
        type: documents.type,
        folderId: documents.folderId,
        versionNumber: documentVersions.number,
        location: chunks.location,
        text: chunks.text,
      })
      .from(chunks)
      .innerJoin(documents, eq(documents.id, chunks.documentId))
      .innerJoin(documentVersions, eq(documentVersions.id, chunks.versionId))
      .where(inArray(chunks.id, chunkIds))
      .all();
    const byId = new Map(rows.map((row) => [row.chunkId, row]));
    return chunkIds.flatMap((id) => {
      const row = byId.get(id);
      if (!row) return [];
      const { folderId, ...result } = row;
      const folderPath = folderId === null ? '' : (paths.get(folderId) ?? '');
      return [{ ...result, folderPath, matches: matches.get(id) ?? [] }];
    });
  }
}
