import { resolve } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { embeddingPrompts } from '../../../src/core/models/embedding-prompts';
import type { Model } from '../../../src/core/models/models';
import { openDatabase } from '../../../src/core/db/database';
import { embeddingIndexes, embeddings } from '../../../src/core/db/schema';
import { Embeddings } from '../../../src/core/search/embeddings';
import { AppError } from '../../../src/shared/errors';

const model = (name: string, title: string | null = null) =>
  ({ name, hash: name, metadata: { title } }) as Model;

function setUp() {
  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());
  const embed = vi.fn((texts: string[]) =>
    Promise.resolve(texts.map((text) => Float32Array.of(text.length, 0, 1))),
  );
  const store = new Embeddings({ db, runtime: { embed } });
  const embedded = () => embed.mock.calls.flatMap(([texts]) => texts);
  return { db, embed, store, embedded };
}
const passages = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ hash: `h${index}`, text: `text ${index}` }));
const background = { priority: 'background' } as const;

test('creates one vector for each text and model', async () => {
  const { db, store, embedded } = setUp();
  const first = model('nomic-embed-text-v1.5.Q8_0');
  await store.store(first, [...passages(3), ...passages(2)], background);
  await store.store(first, passages(4), background);
  expect(embedded()).toEqual([0, 1, 2, 3].map((index) => `search_document: text ${index}`));

  await store.store(model('other'), passages(2), background);
  expect(db.select().from(embeddings).all()).toHaveLength(6);
  expect(db.select().from(embeddingIndexes).all()).toMatchObject([
    { modelHash: 'nomic-embed-text-v1.5.Q8_0', dimensions: 3 },
    { modelHash: 'other', dimensions: 3 },
  ]);
});

test('continues after a failed batch', async () => {
  const { db, embed, store } = setUp();
  embed.mockImplementationOnce((texts) => Promise.resolve(texts.map(() => Float32Array.of(1))));
  embed.mockRejectedValueOnce(new AppError('MODEL_FAILED'));
  await expect(store.store(model('a'), passages(20), background)).rejects.toThrow(AppError);
  expect(db.select().from(embeddings).all()).toHaveLength(8);

  embed.mockClear();
  await store.store(model('a'), passages(20), background);
  expect(embed.mock.calls.map(([texts]) => texts.length)).toEqual([8, 4]);
  expect(db.select().from(embeddings).all()).toHaveLength(20);
});

test('stores vectors in the form that the database compares', async () => {
  const { db, store } = setUp();
  await store.store(model('a'), passages(1), background);
  const query = await store.forQuery(model('a'), 'text 5', background);
  const [row] = db.$client
    .prepare('SELECT vec_distance_cosine(vector, ?) AS distance FROM embeddings')
    .all(query) as { distance: number }[];
  expect(row?.distance).toBeCloseTo(0, 5);
});

test.each([
  ['nomic-embed-text-v1.5.Q8_0', null, 'search_query: '],
  ['model', 'Nomic Embed Text v1.5', 'search_query: '],
  ['multilingual-e5-small-q8', null, 'query: '],
  ['embeddinggemma-300M-Q8_0', null, 'task: search result | query: '],
  ['bge-small-en-v1.5-q8', null, 'Represent this sentence for searching relevant passages: '],
  ['bge-m3-Q8_0', null, ''],
  ['something-else5', null, ''],
])('knows the texts that %s needs', (name, title, query) => {
  expect(embeddingPrompts(model(name, title)).query).toBe(query);
});
