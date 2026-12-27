import { and, eq, ne, sql } from 'drizzle-orm';
import type { DocumentFilter } from '../../shared/domain/library';
import { type Database, mapFile } from '../db/database';
import { embeddingIndexes, embeddings } from '../db/schema';
import { chunksWhere } from './keyword-index';

export interface VectorMatch {
  chunkId: number;
  /** From 0 for the same direction to 2 for the opposite one. */
  distance: number;
}

/** Finds the passages whose vectors are closest to the vector of a question. */
export interface VectorIndex {
  search(modelHash: string, vector: Buffer, filter: DocumentFilter, limit: number): VectorMatch[];
  /** The model whose vectors search uses now. */
  activeModel(): string | undefined;
  /** Whether every passage has a vector of this model. */
  isComplete(modelHash: string): boolean;
  /** Prepares an index for a model. It is used at once if there is no other one. */
  prepare(modelHash: string, dimensions: number): void;
  /** Uses the index of this model from now on, and deletes all others. */
  activate(modelHash: string): void;
}

const smallPart = 0.2;

/**
 * Compares the question with every vector. The vectors are read from the table that stores them, so
 * there is no second copy that could differ from it. Passages that were deleted are never found.
 */
export class ExactVectorIndex implements VectorIndex {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  search(modelHash: string, vector: Buffer, filter: DocumentFilter, limit: number): VectorMatch[] {
    mapFile(this.#db);
    const where = chunksWhere(filter);
    // SQLite keeps the order of tables in a cross join. Reading all vectors in their stored order
    // is fast, but for a small part of the library it is faster to start with its passages.
    const share = this.#db.get<{ selected: number; total: number }>(sql`
      SELECT count(*) FILTER (WHERE ${where}) AS selected, count(*) AS total FROM chunks`);
    const isSmallPart = share.selected < share.total * smallPart;
    const tables = isSmallPart
      ? sql`chunks CROSS JOIN embeddings`
      : sql`embeddings CROSS JOIN chunks INDEXED BY chunks_hash`;
    // The plus sign keeps SQLite from looking up every document for every vector.
    const condition = isSmallPart ? where : sql`+${where}`;
    return this.#db.all<VectorMatch>(sql`
      SELECT chunks.id AS chunkId, vec_distance_cosine(embeddings.vector, ${vector}) AS distance
      FROM ${tables} ON embeddings.chunk_hash = chunks.hash
      WHERE embeddings.model_hash = ${modelHash} AND ${condition}
      ORDER BY distance, chunks.id LIMIT ${limit}`);
  }

  activeModel(): string | undefined {
    return this.#db
      .select()
      .from(embeddingIndexes)
      .where(eq(embeddingIndexes.status, 'active'))
      .get()?.modelHash;
  }

  isComplete(modelHash: string): boolean {
    const row = this.#db.get<{ missing: number }>(sql`
      SELECT EXISTS (SELECT 1 FROM chunks WHERE NOT EXISTS (
        SELECT 1 FROM embeddings
        WHERE chunk_hash = chunks.hash AND model_hash = ${modelHash})) AS missing`);
    return row.missing === 0;
  }

  prepare(modelHash: string, dimensions: number): void {
    this.#db.transaction((tx) => {
      const active = this.activeModel();
      // An index that was not finished before the next change of the model is not needed.
      tx.delete(embeddingIndexes)
        .where(
          and(eq(embeddingIndexes.status, 'building'), ne(embeddingIndexes.modelHash, modelHash)),
        )
        .run();
      tx.insert(embeddingIndexes)
        .values({ modelHash, dimensions, status: active ? 'building' : 'active' })
        .onConflictDoNothing()
        .run();
    });
  }

  activate(modelHash: string): void {
    this.#db.transaction((tx) => {
      tx.delete(embeddingIndexes).where(ne(embeddingIndexes.modelHash, modelHash)).run();
      tx.update(embeddingIndexes)
        .set({ status: 'active' })
        .where(eq(embeddingIndexes.modelHash, modelHash))
        .run();
    });
  }

  /** Deletes the vectors of texts that no passage contains any more. */
  prune(): void {
    this.#db
      .delete(embeddings)
      .where(sql`${embeddings.chunkHash} NOT IN (SELECT hash FROM chunks)`)
      .run();
  }
}
