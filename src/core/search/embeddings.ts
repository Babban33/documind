import { and, eq, inArray } from 'drizzle-orm';
import { embeddingPrompts } from '../models/embedding-prompts';
import type { Model } from '../models/models';
import type { AiRuntime, UseOptions } from '../models/runtime';
import type { Database } from '../db/database';
import { embeddingIndexes, embeddings } from '../db/schema';

/** Small enough that a waiting question starts soon, and that little is lost in a failure. */
const batchSize = 8;

export interface Passage {
  /** Identifies the text. Equal texts have equal hashes. */
  hash: string;
  text: string;
}

interface EmbeddingsOptions {
  db: Database;
  runtime: Pick<AiRuntime, 'embed'>;
}

/** Creates vectors and stores them by text and model, so that no text is processed twice. */
export class Embeddings {
  readonly #options: EmbeddingsOptions;

  constructor(options: EmbeddingsOptions) {
    this.#options = options;
  }

  /**
   * Stores a vector for each passage that has none. After a failure, the finished passages are
   * kept and the next call continues with the others.
   */
  async store(model: Model, passages: Passage[], options: UseOptions): Promise<void> {
    const { db, runtime } = this.#options;
    const prompt = embeddingPrompts(model).passage;
    const missing = this.#withoutVector(model, passages);
    for (let start = 0; start < missing.length; start += batchSize) {
      const batch = missing.slice(start, start + batchSize);
      const vectors = await runtime.embed(
        batch.map(({ text }) => prompt + text),
        { ...options, model },
      );
      db.transaction((tx) => {
        for (const [index, { hash }] of batch.entries()) {
          const vector = vectors[index];
          if (!vector) throw new Error('The engine returned too few vectors');
          tx.insert(embeddingIndexes)
            .values({ modelHash: model.hash, dimensions: vector.length, status: 'building' })
            .onConflictDoNothing()
            .run();
          tx.insert(embeddings)
            .values({ chunkHash: hash, modelHash: model.hash, vector: toBytes(vector) })
            .onConflictDoNothing()
            .run();
        }
      });
    }
  }

  /** Creates the vector of a question, which only matches vectors of the same model. */
  async forQuery(model: Model, query: string, options: UseOptions): Promise<Buffer> {
    const text = embeddingPrompts(model).query + query;
    const [vector] = await this.#options.runtime.embed([text], { ...options, model });
    if (!vector) throw new Error('The engine returned no vector');
    return toBytes(vector);
  }

  #withoutVector(model: Model, passages: Passage[]): Passage[] {
    const distinct = new Map(passages.map((passage) => [passage.hash, passage]));
    const stored = this.#options.db
      .select({ hash: embeddings.chunkHash })
      .from(embeddings)
      .where(
        and(
          eq(embeddings.modelHash, model.hash),
          inArray(embeddings.chunkHash, [...distinct.keys()]),
        ),
      )
      .all();
    for (const { hash } of stored) distinct.delete(hash);
    return [...distinct.values()];
  }
}

const toBytes = ({ buffer, byteOffset, byteLength }: Float32Array) =>
  Buffer.from(buffer, byteOffset, byteLength);
