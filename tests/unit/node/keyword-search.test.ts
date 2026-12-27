import { expect, test } from 'vitest';
import { folders } from '../../../src/core/db/schema';
import { toKeywordQuery } from '../../../src/core/search/keyword-query';
import type { DocumentFilter } from '../../../src/shared/domain/library';
import { addSearch, setUpSearch } from './search-set-up';

function setUp() {
  const set = setUpSearch();
  const { search } = addSearch(set);
  const run = async (query: string, filter: DocumentFilter = {}) =>
    (await search.run({ query, filter, limit: 20, mode: 'keyword' })).results;
  const names = async (query: string, filter?: DocumentFilter) =>
    (await run(query, filter)).map(({ documentName }) => documentName);
  return { ...set, run, names };
}

test('finds contents, not only names, and gives their place', async () => {
  const { add, run } = setUp();
  add({ name: 'report.pdf', pages: ['Introduction', 'The annual revenue increased by 12%.'] });
  add({ name: 'revenue.pdf', pages: ['Nothing to see here'] });
  expect(await run('revenues')).toEqual([
    {
      chunkId: 2,
      documentId: 1,
      documentName: 'report.pdf',
      type: 'pdf',
      folderPath: '',
      versionNumber: 1,
      location: { kind: 'page', page: 2 },
      text: 'The annual revenue increased by 12%.',
      matches: [{ start: 11, end: 18 }],
    },
  ]);
});

test('ranks passages with more of the words first', async () => {
  const { add, names } = setUp();
  add({ name: 'one.pdf', pages: ['The budget was discussed in the meeting about the garden.'] });
  add({ name: 'both.pdf', pages: ['The marketing budget was discussed in the meeting.'] });
  add({ name: 'none.pdf', pages: ['The garden is green.'] });
  expect(await names('What is the marketing budget?')).toEqual(['both.pdf', 'one.pdf']);
});

test('text in quotation marks must appear exactly', async () => {
  const { add, names } = setUp();
  add({ name: 'exact.pdf', pages: ['The net profit margin was high.'] });
  add({ name: 'apart.pdf', pages: ['The profit was high and the net margin low.'] });
  expect(await names('net profit')).toHaveLength(2);
  expect(await names('"net profit"')).toEqual(['exact.pdf']);
  expect(await names('“net profit” low')).toEqual(['exact.pdf']);
});

test('finds codes, accents and other scripts', async () => {
  const { add, names } = setUp();
  add({ name: 'code.pdf', pages: ['Invoice INV-2023-0042 was paid'] });
  add({ name: 'other.pdf', pages: ['Invoice INV-2023-0043 was paid'] });
  add({ name: 'accent.pdf', pages: ['Das Café in Zürich'] });
  add({ name: 'greek.pdf', pages: ['Η ετήσια αναφορά'] });
  expect(await names('INV-2023-0042')).toEqual(['code.pdf']);
  expect(await names('cafe zurich')).toEqual(['accent.pdf']);
  expect(await names('αναφορά')).toEqual(['greek.pdf']);
});

test.each([
  '"',
  '""',
  '"unfinished',
  "'; DROP TABLE chunks; --",
  'a AND',
  'NOT OR NEAR(',
  'text:value',
  '*',
  '^start*',
  '(((',
  'col : {a b}',
  'report\0"x',
  '\\',
  '?!…',
  '-report',
  '+a +b',
  'word '.repeat(190),
])('input cannot break the query: %j', async (input) => {
  const { add, run } = setUp();
  add({ pages: ['A report about words'] });
  await run(input);
  expect(await run('report')).toHaveLength(1);
});

test('ignores the frequent words of a question unless there are no others', () => {
  expect(toKeywordQuery('What was the revenue in 2024?')).toBe('"revenue" OR "2024?"');
  expect(toKeywordQuery('Who are you?')).toBe('"Who" OR "are" OR "you?"');
  expect(toKeywordQuery('"net profit" 2024')).toBe('("net profit") AND ("2024") OR ("net profit")');
  expect(toKeywordQuery(' … ')).toBeUndefined();
});

test('filters by type, folder, date, status and document', async () => {
  const { db, add, names } = setUp();
  const insertFolder = (name: string, parentId: number | null) =>
    db
      .insert(folders)
      .values({ name, parentId, sourcePath: `/${name}` })
      .returning({ id: folders.id })
      .get().id;
  const outer = insertFolder('outer', null);
  const inner = insertFolder('inner', outer);
  const pages = ['The same text'];
  add({ name: 'a.pdf', pages, sourceModifiedAt: 100 });
  add({ name: 'b.csv', type: 'csv', pages, folderId: outer, sourceModifiedAt: 200 });
  const last = add({
    name: 'c.txt',
    type: 'txt',
    pages,
    folderId: inner,
    sourceModifiedAt: 300,
    status: 'failed',
  });
  expect(await names('text')).toEqual(['a.pdf', 'b.csv', 'c.txt']);
  expect(await names('text', { types: ['csv', 'txt'] })).toEqual(['b.csv', 'c.txt']);
  expect(await names('text', { folderId: outer })).toEqual(['b.csv', 'c.txt']);
  expect(await names('text', { folderId: inner })).toEqual(['c.txt']);
  expect(await names('text', { modifiedFrom: 200 })).toEqual(['b.csv', 'c.txt']);
  expect(await names('text', { modifiedFrom: 150, modifiedTo: 200 })).toEqual(['b.csv']);
  expect(await names('text', { status: 'ready' })).toEqual(['a.pdf', 'b.csv']);
  expect(await names('text', { documentIds: [last] })).toEqual(['c.txt']);
  expect(await names('text', { documentIds: [] })).toEqual([]);
});

test('follows changes and deletions', async () => {
  const { db, library, add, setPages, names } = setUp();
  const first = add({ name: 'a.pdf', pages: ['The old statement'] });
  add({ name: 'b.pdf', pages: ['Another statement'] });
  setPages(first, ['The new sentence']);
  expect(await names('old')).toEqual([]);
  expect(await names('sentence')).toEqual(['a.pdf']);
  library.remove([first]);
  expect(await names('sentence')).toEqual([]);
  expect(await names('statement')).toEqual(['b.pdf']);
  // Fails if the index and the passages differ.
  db.$client.exec(`INSERT INTO chunks_fts (chunks_fts, rank) VALUES ('integrity-check', 1)`);
});

test('marks matches in the right place', async () => {
  const { add, run } = setUp();
  add({ pages: ['Ünïcode 😀 growth, and more growth'] });
  const [result] = await run('growth');
  expect(result?.matches.map(({ start, end }) => result.text.slice(start, end))).toEqual([
    'growth',
    'growth',
  ]);
});
