import { expect, test } from 'vitest';
import { fuse } from '../../../src/core/search/fusion';
import { SearchHistory } from '../../../src/core/search/history';
import type { SearchMode } from '../../../src/shared/domain/search';
import { AppError } from '../../../src/shared/errors';
import { addSearch, setUpSearch } from './search-set-up';

function setUp() {
  const set = setUpSearch();
  const extended = { ...set, ...addSearch(set) };
  const run = async (query: string, mode: SearchMode = 'hybrid', limit = 20) => {
    const { results, meaning } = await extended.search.run({ query, filter: {}, limit, mode });
    return { names: results.map(({ documentName }) => documentName), meaning, results };
  };
  return { ...extended, run };
}

test('joins orders by position', () => {
  expect(fuse([])).toEqual([]);
  expect(fuse([[1, 2, 3], []])).toEqual([1, 2, 3]);
  // The third is in both orders, so it is better than the first of either.
  expect(
    fuse([
      [1, 3],
      [2, 3],
    ]),
  ).toEqual([3, 1, 2]);
  expect(
    fuse([
      [1, 2, 3],
      [3, 2, 1],
    ]),
  ).toEqual([1, 3, 2]);
});

test('joins results by words and by meaning, without repeating a passage', async () => {
  const { add, embedAll, run } = setUp();
  // The engine of the tests compares words, so frequent words count only for the vectors.
  add({ name: 'both.pdf', pages: ['what is the budget'] });
  add({ name: 'words.pdf', pages: ['budget one two three four five six seven eight nine ten'] });
  add({ name: 'meaning.pdf', pages: ['what is the plan'] });
  await embedAll();
  const { names, meaning } = await run('what is the budget');
  expect(meaning).toBe('used');
  expect(names).toEqual(['both.pdf', 'words.pdf', 'meaning.pdf']);
  expect((await run('what is the budget', 'keyword')).names).not.toContain('meaning.pdf');
  expect((await run('what is the budget', 'semantic')).names.slice(0, 2)).toEqual([
    'both.pdf',
    'meaning.pdf',
  ]);
  expect((await run('what is the budget', 'hybrid', 1)).names).toEqual(['both.pdf']);
});

test('a phrase in quotation marks excludes similar passages', async () => {
  const { add, embedAll, run } = setUp();
  add({ name: 'exact.pdf', pages: ['the net profit was high'] });
  add({ name: 'similar.pdf', pages: ['the profit net was high'] });
  await embedAll();
  expect(await run('"net profit"')).toMatchObject({ names: ['exact.pdf'], meaning: 'skipped' });
  expect((await run('net profit')).names).toHaveLength(2);
});

test('returns results by words when search by meaning is not possible', async () => {
  const { add, embedAll, run, provider, state } = setUp();
  add({ name: 'a.pdf', pages: ['the budget'] });
  const expected = { names: ['a.pdf'] };
  // There are no vectors yet.
  expect(await run('budget')).toMatchObject({ ...expected, meaning: 'unavailable' });

  await embedAll();
  add({ name: 'new.pdf', pages: ['something else'] });
  expect(await run('budget')).toMatchObject({ ...expected, meaning: 'incomplete' });

  provider.before = (call) => {
    if (call === 'embed') throw new AppError('MODEL_FAILED');
  };
  expect(await run('budget')).toMatchObject({ ...expected, meaning: 'failed' });
  expect(state.errors).toHaveLength(1);

  // The user removed the model that made the vectors.
  state.models = [];
  expect(await run('budget')).toMatchObject({ ...expected, meaning: 'unavailable' });
  expect(await run('budget', 'semantic')).toMatchObject({ names: [], meaning: 'unavailable' });
});

test('a search that was cancelled does not return partial results', async () => {
  const { add, embedAll, search, provider } = setUp();
  add({ pages: ['the budget'] });
  await embedAll();
  const controller = new AbortController();
  provider.before = () => {
    controller.abort();
    throw new AppError('UNAVAILABLE');
  };
  const request = { query: 'budget', filter: {}, limit: 5, mode: 'hybrid' } as const;
  await expect(
    search.run(request, { priority: 'interactive', signal: controller.signal }),
  ).rejects.toThrow('aborted');
});

test('sorts the best results again if this is on, and works without', async () => {
  const { add, run, state, provider } = setUp();
  // The first one repeats a word, which keyword search likes and the reranker ignores.
  add({ name: 'repeats.pdf', pages: ['budget budget budget'] });
  add({
    name: 'answers.pdf',
    pages: ['the marketing budget and many other words that make it long'],
  });
  add({ name: 'other.pdf', pages: ['marketing marketing marketing'] });
  const before = (await run('budget marketing')).names;
  expect(provider.calls).not.toContain('rank');

  state.reranks = true;
  expect((await run('budget marketing')).names[0]).toBe('answers.pdf');
  expect(provider.calls).toContain('rank');

  provider.before = () => {
    throw new AppError('MODEL_FAILED');
  };
  expect((await run('budget marketing')).names).toEqual(before);
  expect(state.errors).toHaveLength(1);
});

test('remembers the last different searches', () => {
  const { db } = setUp();
  const history = new SearchHistory(db);
  expect(history.list()).toEqual([]);
  for (let count = 1; count <= 12; count += 1) history.add(`query ${count}`);
  history.add('query 5');
  expect(history.list()).toHaveLength(10);
  expect(history.list().slice(0, 3)).toEqual(['query 5', 'query 12', 'query 11']);
  history.clear();
  expect(history.list()).toEqual([]);
});
