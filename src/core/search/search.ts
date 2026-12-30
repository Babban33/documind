import { eq, inArray } from 'drizzle-orm';
import type { DocumentFilter } from '../../shared/domain/library';
import type {
  MeaningSearch,
  SearchMode,
  SearchResponse,
  SearchResult,
} from '../../shared/domain/search';
import type { Database } from '../db/database';
import { chunks, documents, documentVersions } from '../db/schema';
import type { Library } from '../library/library';
import type { Model } from '../models/models';
import type { AiRuntime, UseOptions } from '../models/runtime';
import { describePassage } from './chunker';
import type { Embeddings } from './embeddings';
import { fuse } from './fusion';
import type { KeywordIndex } from './keyword-index';
import { hasExactPhrase } from './keyword-query';
import type { VectorIndex } from './vector-index';

interface SearchOptions {
  db: Database;
  library: Library;
  keywords: KeywordIndex;
  vectors: VectorIndex;
  embeddings: Pick<Embeddings, 'forQuery'>;
  /** Finds the model that made an index, if the user still has it. */
  modelByHash: (hash: string) => Model | undefined;
  runtime: Pick<AiRuntime, 'rank'>;
  /** Whether a reranker sorts the best results again. */
  reranks: () => boolean;
  onFailed: (error: unknown) => void;
}

export interface SearchRequest {
  query: string;
  filter: DocumentFilter;
  limit: number;
  mode: SearchMode;
}

/** How many results of each kind are joined, even if fewer are asked for. */
const candidates = 50;
/** Sorting one passage again takes about half a second without a graphics processor. */
const reranked = 10;

/** Finds passages in the current versions of all documents. */
export class Search {
  readonly #options: SearchOptions;

  constructor(options: SearchOptions) {
    this.#options = options;
  }

  /** Never fails because of a model: the results by words are always returned. */
  async run(
    { query, filter, limit, mode }: SearchRequest,
    use: Omit<UseOptions, 'model'> = { priority: 'interactive' },
  ): Promise<SearchResponse> {
    const depth = Math.max(limit, candidates);
    const byWords = mode === 'semantic' ? [] : this.#options.keywords.search(query, filter, depth);
    // A passage without the phrase is wrong, no matter how similar its meaning is.
    const isExact = mode === 'keyword' || (mode === 'hybrid' && hasExactPhrase(query));
    const { ids: byMeaning, meaning } = isExact
      ? { ids: [], meaning: 'skipped' as const }
      : await this.#byMeaning(query, filter, depth, use);

    const results = this.#describe(query, fuse([byWords, byMeaning]).slice(0, limit));
    return { results: isExact ? results : await this.#rerank(query, results, use), meaning };
  }

  async #byMeaning(
    query: string,
    filter: DocumentFilter,
    limit: number,
    use: UseOptions,
  ): Promise<{ ids: number[]; meaning: MeaningSearch }> {
    const { vectors, embeddings, modelByHash, onFailed } = this.#options;
    const active = vectors.activeModel();
    // Vectors of one model cannot be compared with a question from another one.
    const model = active === undefined ? undefined : modelByHash(active);
    if (!model) return { ids: [], meaning: 'unavailable' };
    try {
      const vector = await embeddings.forQuery(model, query, use);
      const found = vectors.search(model.hash, vector, filter, limit);
      const meaning = vectors.isComplete(model.hash) ? 'used' : 'incomplete';
      return { ids: found.map(({ chunkId }) => chunkId), meaning };
    } catch (error) {
      use.signal?.throwIfAborted();
      onFailed(error);
      return { ids: [], meaning: 'failed' };
    }
  }

  /** Lets a model read the best results together with the query, which is slow but precise. */
  async #rerank(query: string, results: SearchResult[], use: UseOptions): Promise<SearchResult[]> {
    const { reranks, runtime, onFailed } = this.#options;
    if (!reranks() || results.length < 2) return results;
    const best = results.slice(0, reranked);
    try {
      const scores = await runtime.rank(query, best.map(describePassage), use);
      const order = best.map((result, index) => ({ result, score: scores[index] ?? 0 }));
      order.sort((a, b) => b.score - a.score);
      return [...order.map(({ result }) => result), ...results.slice(reranked)];
    } catch (error) {
      use.signal?.throwIfAborted();
      onFailed(error);
      return results;
    }
  }

  /** Every passage of a document, from its start to its end. */
  passages(documentId: number): SearchResult[] {
    return this.#describe('', this.#chunkIds(documentId));
  }

  /** Passages from the whole length of a document, so that the first few already represent it. */
  sample(documentId: number, limit: number): SearchResult[] {
    return this.#describe('', spread(this.#chunkIds(documentId)).slice(0, limit));
  }

  #chunkIds(documentId: number): number[] {
    return this.#options.db
      .select({ id: chunks.id })
      .from(chunks)
      .where(eq(chunks.documentId, documentId))
      .orderBy(chunks.ordinal)
      .all()
      .map(({ id }) => id);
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

/** Sorts the first and last item to the front, then the middle, then the quarters and so on. */
export function spread<Item>(items: Item[]): Item[] {
  const order = new Set<Item>();
  const add = (index: number) => {
    const item = items[Math.round(index)];
    if (item !== undefined) order.add(item);
  };
  const last = items.length - 1;
  for (let parts = 1; order.size < items.length; parts *= 2) {
    for (let part = 0; part <= parts; part += 1) add((last * part) / parts);
  }
  return [...order];
}
