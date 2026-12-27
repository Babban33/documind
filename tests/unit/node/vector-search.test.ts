import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { expect, onTestFinished, test, vi } from 'vitest';
import { embeddingIndexes, embeddings, documents, folders } from '../../../src/core/db/schema';
import { JobQueue } from '../../../src/core/jobs/queue';
import type { Model } from '../../../src/core/models/models';
import { Embeddings } from '../../../src/core/search/embeddings';
import { Indexing } from '../../../src/core/search/indexing';
import { ExactVectorIndex } from '../../../src/core/search/vector-index';
import type { DocumentFilter } from '../../../src/shared/domain/library';
import { AppError } from '../../../src/shared/errors';
import { FakeProvider } from './fake-provider';
import { setUpSearch } from './search-set-up';
import { temporaryFolder } from './temporary-folder';

const model = (hash: string) =>
  ({ hash, name: hash, metadata: { title: null, dimensions: 64 } }) as Model;
const interactive = { priority: 'interactive' } as const;

async function setUp(file?: string) {
  const set = setUpSearch(file);
  const { db } = set;
  const provider = new FakeProvider();
  await provider.load({
    kind: 'embedding',
    path: '',
    architecture: '',
    device: 'cpu',
    contextSize: 2048,
    threads: 0,
  });
  const embed = vi.fn((texts: string[]) => provider.embed(texts));
  let chosen: Model | undefined = model('first');
  const index = new ExactVectorIndex(db);
  const vectors = new Embeddings({ db, runtime: { embed } });
  const indexing = new Indexing({
    db,
    queue: () => queue,
    embeddings: vectors,
    index,
    chosenModel: () => chosen,
  });
  const queue: JobQueue = new JobQueue({
    db,
    handlers: { embed: indexing.embedJob, reindex: indexing.reindexJob },
    laneLimit: () => 1,
    onChange: () => undefined,
    onUnexpectedError: (_job, error) => {
      throw error;
    },
    retryDelayMs: 1,
  });
  queue.start();
  onTestFinished(() => queue.stop());
  const settled = () =>
    vi.waitFor(() => expect(queue.counts()).toMatchObject({ queued: 0, running: 0 }));

  /** Texts that are closest to the question, best first. */
  const find = async (query: string, filter: DocumentFilter = {}, limit = 10) => {
    const hash = index.activeModel();
    if (!hash) return [];
    const vector = await vectors.forQuery(model(hash), query, interactive);
    return index.search(hash, vector, filter, limit).map(({ chunkId }) => {
      const row = db.$client.prepare('SELECT text FROM chunks WHERE id = ?').get(chunkId);
      return (row as { text: string }).text;
    });
  };
  const choose = (hash: string | undefined) => {
    chosen = hash === undefined ? undefined : model(hash);
    indexing.update();
  };
  return { ...set, embed, index, indexing, queue, settled, find, choose };
}

test('finds the closest passages of new, changed and remaining documents', async () => {
  const { db, library, add, setPages, indexing, settled, find, index } = await setUp();
  const first = add({ pages: ['cats sleep in the sun', 'dogs run in the park'] });
  const second = add({ pages: ['ships sail on the sea'] });
  indexing.update();
  await settled();
  expect((await find('dogs run'))[0]).toBe('dogs run in the park');
  expect(await find('dogs run', {}, 1)).toHaveLength(1);

  const version = setPages(second, ['dogs run on the beach']);
  indexing.add(second, version);
  await settled();
  expect(await find('dogs run on the beach')).toHaveLength(3);
  expect((await find('dogs run on the beach'))[0]).toBe('dogs run on the beach');
  expect(await find('ships sail')).not.toContain('ships sail on the sea');

  library.remove([first]);
  expect(await find('dogs run')).toEqual(['dogs run on the beach']);
  index.prune();
  expect(db.select().from(embeddings).all()).toHaveLength(1);
});

test('filters by document properties', async () => {
  const { db, add, indexing, settled, find } = await setUp();
  const folder = db
    .insert(folders)
    .values({ name: 'f', sourcePath: '/f' })
    .returning({ id: folders.id })
    .get().id;
  add({ pages: ['a report about cats'], type: 'pdf', sourceModifiedAt: 100 });
  add({ pages: ['a table about cats'], type: 'csv', sourceModifiedAt: 200, folderId: folder });
  indexing.update();
  await settled();
  expect(await find('cats')).toHaveLength(2);
  expect(await find('cats', { types: ['csv'] })).toEqual(['a table about cats']);
  expect(await find('cats', { folderId: folder })).toEqual(['a table about cats']);
  expect(await find('cats', { modifiedTo: 100 })).toEqual(['a report about cats']);
});

test('uses the old index until the new one is complete', async () => {
  const { db, add, embed, index, indexing, settled, find, choose } = await setUp();
  for (let count = 0; count < 5; count += 1) add({ pages: [`passage number ${count}`] });
  indexing.update();
  await settled();
  expect(index.activeModel()).toBe('first');

  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = embed.getMockImplementation();
  embed.mockImplementationOnce(async (texts) => {
    reached.resolve();
    await release.promise;
    return original?.(texts) ?? [];
  });
  choose('second');
  await reached.promise;
  expect(index.activeModel()).toBe('first');
  expect((await find('passage number 3'))[0]).toBe('passage number 3');

  release.resolve();
  await settled();
  expect(index.activeModel()).toBe('second');
  expect((await find('passage number 3'))[0]).toBe('passage number 3');
  const hashes = new Set(
    db
      .select()
      .from(embeddings)
      .all()
      .map(({ modelHash }) => modelHash),
  );
  expect([...hashes]).toEqual(['second']);
  expect(db.select().from(embeddingIndexes).all()).toHaveLength(1);
});

test('repeats failed work later, and the document stays usable', async () => {
  const { db, add, embed, indexing, settled, find } = await setUp();
  const id = add({ pages: ['one two three'], status: 'chunked' });
  embed.mockRejectedValue(new AppError('MODEL_MISSING'));
  indexing.add(id, 1);
  await settled();
  const status = () => db.select().from(documents).where(eq(documents.id, id)).get()?.status;
  expect(status()).toBe('ready');
  expect(db.select().from(embeddings).all()).toHaveLength(0);

  embed.mockReset();
  embed.mockImplementation((texts) =>
    Promise.resolve(texts.map(() => new Float32Array(64).fill(0.125))),
  );
  indexing.update();
  await settled();
  expect(await find('one')).toHaveLength(1);
  embed.mockClear();
  indexing.update();
  await settled();
  expect(embed).not.toHaveBeenCalled();
});

test('documents are ready at once without an embedding model', async () => {
  const { db, add, indexing, choose, embed } = await setUp();
  choose(undefined);
  const id = add({ pages: ['text'], status: 'chunked' });
  indexing.add(id, 1);
  expect(db.select().from(documents).get()?.status).toBe('ready');
  expect(embed).not.toHaveBeenCalled();
});

test('results persist after a restart', async () => {
  const file = join(temporaryFolder(), 'library.db');
  const before = await setUp(file);
  before.add({ pages: ['cats sleep in the sun', 'dogs run in the park'] });
  before.indexing.update();
  await before.settled();
  await before.queue.stop();
  before.db.$client.close();

  const after = await setUp(file);
  expect(after.index.activeModel()).toBe('first');
  expect((await after.find('dogs run'))[0]).toBe('dogs run in the park');
  // Only the question needed the model.
  expect(after.embed).toHaveBeenCalledOnce();
});
