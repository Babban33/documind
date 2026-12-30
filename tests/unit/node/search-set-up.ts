import { resolve } from 'node:path';
import { onTestFinished } from 'vitest';
import { openDatabase } from '../../../src/core/db/database';
import { blobs, chunks, documents, documentVersions, segments } from '../../../src/core/db/schema';
import { ContentStore } from '../../../src/core/db/content-store';
import type { Model } from '../../../src/core/models/models';
import { Library } from '../../../src/core/library/library';
import { chunkSegment } from '../../../src/core/search/chunker';
import { Embeddings } from '../../../src/core/search/embeddings';
import { KeywordIndex } from '../../../src/core/search/keyword-index';
import { Search } from '../../../src/core/search/search';
import { ExactVectorIndex } from '../../../src/core/search/vector-index';
import { FakeProvider } from './fake-provider';

type NewDocument = Partial<typeof documents.$inferInsert> & { pages: string[] };

/** A database with documents that are ready for search. */
export function setUpSearch(file = ':memory:') {
  const db = openDatabase({
    file,
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());

  const library = new Library(db, new ContentStore('unused'));
  let count = 0;

  /** Stores a document. Each page becomes a segment. */
  const add = ({ pages, ...values }: NewDocument): number => {
    count += 1;
    const blobHash = String(count);
    db.insert(blobs).values({ hash: blobHash, size: 1 }).run();
    const { documentId } = db
      .insert(documents)
      .values({
        name: `document-${count}.pdf`,
        type: 'pdf',
        sourcePath: `/${count}`,
        sourceSize: 1,
        sourceModifiedAt: count * 1000,
        status: 'ready',
        ...values,
      })
      .returning({ documentId: documents.id })
      .get();
    setPages(documentId, pages, blobHash);
    return documentId;
  };

  const setPages = (documentId: number, pages: string[], blobHash = '1') => {
    const number = db.select().from(documentVersions).all().length + 1;
    const { versionId } = db
      .insert(documentVersions)
      .values({ documentId, number, blobHash })
      .returning({ versionId: documentVersions.id })
      .get();
    db.$client.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
    let ordinal = 0;
    for (const [index, text] of pages.entries()) {
      const location = { kind: 'page' as const, page: index + 1 };
      const { segmentId } = db
        .insert(segments)
        .values({ versionId, ordinal: index, text, location })
        .returning({ segmentId: segments.id })
        .get();
      for (const chunk of chunkSegment({ text, location })) {
        db.insert(chunks)
          .values({ ...chunk, versionId, documentId, segmentId, ordinal: ordinal++ })
          .run();
      }
    }
    db.$client
      .prepare('UPDATE documents SET current_version_id = ? WHERE id = ?')
      .run(versionId, documentId);
    return versionId;
  };
  return { db, library, add, setPages };
}

export const embeddingModel = { hash: 'embedding', name: 'embedding', metadata: {} } as Model;

/** Search with an engine that needs no model file. The vectors must be added with `embedAll`. */
export function addSearch({ db, library }: Pick<ReturnType<typeof setUpSearch>, 'db' | 'library'>) {
  const provider = new FakeProvider();
  const state = { models: [embeddingModel], reranks: false, errors: [] as unknown[] };
  const load = (kind: 'embedding' | 'reranker') =>
    provider.load({
      kind,
      path: '',
      architecture: '',
      device: 'cpu',
      contextSize: 2048,
      threads: 0,
    });
  const runtime = {
    embed: (texts: string[]) => load('embedding').then(() => provider.embed(texts)),
    rank: (query: string, passages: string[]) =>
      load('reranker').then(() => provider.rank(query, passages)),
  };
  const vectors = new ExactVectorIndex(db);
  const embeddings = new Embeddings({ db, runtime });
  const search = new Search({
    db,
    library,
    keywords: new KeywordIndex(db),
    vectors,
    embeddings,
    modelByHash: (hash) => state.models.find((model) => model.hash === hash),
    runtime,
    reranks: () => state.reranks,
    onFailed: (error) => state.errors.push(error),
  });
  const embedAll = async () => {
    vectors.prepare(embeddingModel.hash, 64);
    const passages = db.select({ hash: chunks.hash, text: chunks.text }).from(chunks).all();
    await embeddings.store(embeddingModel, passages, { priority: 'background' });
  };
  return { search, provider, state, embedAll };
}
