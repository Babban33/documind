import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { documents } from '../../../src/core/db/schema';
import { setUpLibrary } from './library-set-up';

test('lists the documents that match every filter', async () => {
  const { db, library, source, write, add } = await setUpLibrary();
  await write('Work/Plans/Budget 2026.txt', 'Budget');
  await write('Work/letter.md', 'Letter');
  await write('Home/budget.csv', 'a,b\n1,2');
  await add(source);
  const names = (filter: Parameters<typeof library.documents>[0]) =>
    library.documents(filter, 0, 10).items.map(({ name }) => name);
  const work = library.folders().find(({ name }) => name === 'Work')?.id ?? 0;

  expect(names({})).toEqual(['Budget 2026.txt', 'budget.csv', 'letter.md']);
  expect(names({ folderId: work })).toEqual(['Budget 2026.txt', 'letter.md']);
  expect(names({ folderId: work, name: 'BUDGET' })).toEqual(['Budget 2026.txt']);
  expect(names({ name: '%' })).toEqual([]);
  expect(names({ types: ['csv', 'markdown'] })).toEqual(['budget.csv', 'letter.md']);

  db.update(documents).set({ status: 'ready' }).where(eq(documents.name, 'letter.md')).run();
  db.update(documents).set({ status: 'failed' }).where(eq(documents.name, 'budget.csv')).run();
  expect(names({ status: 'ready' })).toEqual(['letter.md']);
  expect(names({ status: 'failed' })).toEqual(['budget.csv']);
  expect(names({ status: 'processing' })).toEqual(['Budget 2026.txt']);

  expect(library.documents({}, 0, 1)).toMatchObject({
    total: 3,
    items: [{ name: 'Budget 2026.txt', folderPath: 'source/Work/Plans' }],
  });
  expect(library.documentIds({ folderId: work })).toHaveLength(2);
});

test('describes one document', async () => {
  const { library, write, add, documents: list } = await setUpLibrary();
  const path = await write('notes.txt', 'Notes');
  await add(path);
  const [item] = list();
  expect(library.document(item?.id ?? 0)).toMatchObject({
    name: 'notes.txt',
    size: 5,
    sourcePath: path,
    versionNumber: 1,
    tableCount: 0,
    unitCount: null,
  });
  expect(() => library.document(999)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
});
