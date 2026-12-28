import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  comparisons,
  documents,
  documentVersions,
  folders,
  summaries,
} from '../../../src/core/db/schema';
import { readOverview } from '../../../src/core/library/overview';
import { setUpSearch } from './search-set-up';

const minutes = (count: number) => new Date(Date.UTC(2026, 0, 1) + count * 60_000);

function setUp() {
  const set = setUpSearch();
  const { db } = set;
  /** Sets the number and time of the last version that was stored. */
  const note = (versionId: number, number: number, at: number) =>
    db
      .update(documentVersions)
      .set({ number, createdAt: minutes(at), unitCount: 3 })
      .where(eq(documentVersions.id, versionId))
      .run();
  return { ...set, note };
}

test('an empty library has nothing to show', () => {
  expect(readOverview(setUp().db)).toEqual({
    documents: { total: 0, ready: 0, processing: 0, failed: 0, missing: 0 },
    folders: 0,
    pages: 0,
    recent: [],
  });
});

test('counts documents by their state, and pages of current versions', () => {
  const { db, add, setPages, note } = setUp();
  db.insert(folders).values({ name: 'Work', sourcePath: '/work' }).run();
  const changed = add({ pages: ['one'], sourceMissing: true });
  note(1, 1, 0);
  add({ pages: ['two'], status: 'failed' });
  add({ pages: ['three'], status: 'extracted' });
  note(setPages(changed, ['one', 'more']), 2, 60);
  expect(readOverview(db)).toMatchObject({
    documents: { total: 3, ready: 1, processing: 1, failed: 1, missing: 1 },
    folders: 1,
    // Only one of the versions with a page count is in use.
    pages: 3,
  });
});

test('joins documents that arrived together, and lists other work by its time', () => {
  const { db, add, setPages, note } = setUp();
  for (let index = 0; index < 5; index += 1) {
    add({ name: `${index}.pdf`, pages: ['text'] });
    note(index + 1, 1, index);
  }
  add({ name: 'later.pdf', pages: ['text'] });
  note(6, 1, 30);
  // One document changed twice, and another one once.
  note(setPages(1, ['new']), 2, 40);
  note(setPages(1, ['newer']), 3, 41);
  note(setPages(2, ['new']), 2, 42);
  const summary = { text: '', modelName: 'm', targetId: 1 };
  db.insert(summaries)
    .values([
      { ...summary, scope: 'document', createdAt: minutes(35) },
      { ...summary, scope: 'collection', targetId: 0, createdAt: minutes(50) },
      // This document does not exist any more.
      { ...summary, scope: 'document', targetId: 99, createdAt: minutes(51) },
    ])
    .run();
  const comparison = { rows: [], versions: {}, rejected: 0, modelName: 'm' };
  db.insert(comparisons)
    .values([
      { ...comparison, key: '1,2', createdAt: minutes(45) },
      { ...comparison, key: '1,99', createdAt: minutes(46) },
    ])
    .run();

  const { recent } = readOverview(db);
  expect(recent.map(({ kind, at }) => [kind, (at - minutes(0).getTime()) / 60_000])).toEqual([
    ['summary', 50],
    ['comparison', 45],
    ['updated', 42],
    ['summary', 35],
    ['added', 30],
    ['added', 4],
  ]);
  expect(recent[2]).toMatchObject({
    count: 2,
    documents: [
      { id: 2, name: '1.pdf' },
      { id: 1, name: '0.pdf' },
    ],
  });
  expect(recent[5]).toMatchObject({
    count: 5,
    documents: [{ name: '4.pdf' }, { name: '3.pdf' }, { name: '2.pdf' }],
  });

  db.delete(documents).run();
  expect(readOverview(db).recent.map(({ kind }) => kind)).toEqual(['summary']);
});
