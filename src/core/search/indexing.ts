import { and, asc, eq, gt, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { AppError } from '../../shared/errors';
import type { Database } from '../db/database';
import { chunks, documents, embeddings } from '../db/schema';
import type { JobContext, JobHandler, JobQueue } from '../jobs/queue';
import type { Model } from '../models/models';
import { describePassage } from './chunker';
import type { Embeddings } from './embeddings';
import type { VectorIndex } from './vector-index';

const passagesAtOnce = 32;
const lane = 'vectors';

interface IndexingOptions {
  db: Database;
  queue: () => JobQueue;
  embeddings: Embeddings;
  index: VectorIndex;
  /** The embedding model that the user chose, if there is one. */
  chosenModel: () => Model | undefined;
}

/** Creates the vectors that find passages by meaning. */
export class Indexing {
  readonly #options: IndexingOptions;

  constructor(options: IndexingOptions) {
    this.#options = options;
  }

  /** Continues with a document that was divided into passages. */
  add(documentId: number, versionId: number): void {
    if (this.#options.chosenModel()) {
      const key = `embed:${versionId}:${Date.now()}`;
      this.#options.queue().add({ kind: 'embed', key, documentId, payload: { versionId } });
    } else {
      // Keyword search is all that is possible without a model.
      this.#setReady(eq(documents.id, documentId));
    }
  }

  /**
   * Makes sure that every passage has a vector of the chosen model. Call this after the model
   * changed, and at the start, to repeat work that failed or was stopped.
   */
  update(): void {
    const model = this.#options.chosenModel();
    if (!model) return;
    const isComplete = this.#options.index.activeModel() === model.hash;
    if (isComplete && this.#missing(model).length === 0) return;
    const payload = { modelHash: model.hash };
    this.#options.queue().add({ kind: 'reindex', key: `reindex:${model.hash}`, payload });
  }

  /** Creates the vectors of one document. */
  readonly embedJob: JobHandler = {
    lane,
    run: async (job, context) => {
      const model = this.#options.chosenModel();
      const documentId = job.documentId ?? 0;
      const where = and(
        eq(chunks.documentId, documentId),
        eq(chunks.versionId, Number(job.payload['versionId'])),
      );
      if (model) await this.#embed(model, context, where);
      this.#setReady(and(eq(documents.id, documentId), inArray(documents.status, ['chunked'])));
    },
    // The document stays usable: keyword search does not need vectors.
    onEnd: (job) => this.#setReady(eq(documents.id, job.documentId ?? 0)),
  };

  /** Creates the vectors of all documents, then changes search to the new model. */
  readonly reindexJob: JobHandler = {
    lane,
    run: async (job, context) => {
      const model = this.#options.chosenModel();
      // The user chose another model in the meantime, which has its own job.
      if (!model || model.hash !== job.payload['modelHash']) return;
      await this.#embed(model, context);
      this.#options.index.activate(model.hash);
    },
  };

  async #embed(model: Model, { signal, progress }: JobContext, where?: SQL): Promise<void> {
    const { embeddings: vectors, index, chosenModel } = this.#options;
    index.prepare(model.hash, model.metadata.dimensions ?? 0);
    const total = this.#count(model, where);
    let done = 0;
    let last = 0;
    for (;;) {
      const batch = this.#missing(model, and(where, gt(chunks.id, last)));
      if (batch.length === 0) return;
      const passages = batch.map(({ hash, ...source }) => ({
        hash,
        text: describePassage(source),
      }));
      await vectors.store(model, passages, { priority: 'background', signal });
      signal.throwIfAborted();
      if (chosenModel()?.hash !== model.hash) throw new AppError('UNAVAILABLE');
      last = batch.at(-1)?.id ?? last;
      done += batch.length;
      progress(done / Math.max(total, done));
    }
  }

  #withoutVector(model: Model, where?: SQL) {
    return this.#options.db
      .select({ id: chunks.id, hash: chunks.hash, text: chunks.text, location: chunks.location })
      .from(chunks)
      .leftJoin(
        embeddings,
        and(eq(embeddings.chunkHash, chunks.hash), eq(embeddings.modelHash, model.hash)),
      )
      .where(and(isNull(embeddings.chunkHash), where));
  }

  #missing(model: Model, where?: SQL) {
    return this.#withoutVector(model, where).orderBy(asc(chunks.id)).limit(passagesAtOnce).all();
  }

  #count(model: Model, where?: SQL): number {
    const query = this.#withoutVector(model, where).as('missing');
    const row = this.#options.db
      .select({ value: sql<number>`count(*)` })
      .from(query)
      .get();
    return row?.value ?? 0;
  }

  #setReady(where: SQL | undefined): void {
    this.#options.db.update(documents).set({ status: 'ready' }).where(where).run();
  }
}
