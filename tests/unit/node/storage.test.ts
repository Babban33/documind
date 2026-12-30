import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  citations,
  comparisons,
  conversations,
  documentVersions,
  messages,
  summaries,
} from '../../../src/core/db/schema';
import { Storage } from '../../../src/core/library/storage';
import { setUpLibrary } from './library-set-up';
import { temporaryFolder } from './temporary-folder';

const location = { kind: 'page' as const, page: 1 };
const place = { documentName: 'a.txt', folderPath: '', location, excerpt: 'text' };

/** A document with eight versions, whose text has as many letters as the number of the version. */
async function setUp() {
  const set = await setUpLibrary();
  const path = await set.write('a.txt', 'x');
  await set.add(path);
  for (let length = 2; length <= 8; length += 1) {
    await set.write('a.txt', 'x'.repeat(length));
    await set.add(path);
  }
  const dataFolder = temporaryFolder();
  const storage = new Storage(set.db, dataFolder);
  const numbers = () =>
    set.db
      .select({ number: documentVersions.number })
      .from(documentVersions)
      .all()
      .map(({ number }) => number);
  return { ...set, dataFolder, storage, numbers };
}

test('measures what is stored', async () => {
  const { storage, dataFolder, numbers } = await setUp();
  expect(numbers()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  await mkdir(join(dataFolder, 'migration-backups'));
  await writeFile(join(dataFolder, 'migration-backups', 'old.db'), 'copy');
  await writeFile(join(dataFolder, 'library.db'), 'database');
  const measured = await storage.measure();
  expect(measured).toMatchObject({
    folder: dataFolder,
    documents: { count: 1, size: 8 },
    oldVersions: { count: 7, size: 28 },
    unusedVersions: { count: 6, size: 21 },
    database: 8,
    models: { count: 0, size: 0 },
    languages: { count: 0, size: 0 },
    updateCopies: { count: 1, size: 4 },
  });
  expect(measured.freeDisk).toBeGreaterThan(0);

  await storage.removeUpdateCopies();
  expect((await storage.measure()).updateCopies.count).toBe(0);
});

test('keeps the versions that stored texts refer to', async () => {
  const { db, store, storage, numbers, queue, settled } = await setUp();
  const conversationId = db
    .insert(conversations)
    .values({ title: 'a', scope: { folderIds: [], documentIds: [] } })
    .returning()
    .get().id;
  const messageId = db
    .insert(messages)
    .values({ conversationId, role: 'assistant', content: '', status: 'complete' })
    .returning()
    .get().id;
  db.insert(citations)
    .values({ ...place, messageId, number: 1, documentId: 1, versionNumber: 2 })
    .run();
  const source = { ...place, documentId: 1, lowConfidence: false };
  db.insert(summaries)
    .values({
      scope: 'document',
      targetId: 1,
      text: '',
      modelName: 'm',
      citations: [{ ...source, number: 1, versionNumber: 3 }],
    })
    .run();
  db.insert(comparisons)
    .values({
      key: '1,2',
      rows: [
        { aspect: 'a', findings: [null, { text: '', source: { ...source, versionNumber: 5 } }] },
      ],
      versions: {},
      rejected: 0,
      modelName: 'm',
    })
    .run();

  storage.removeUnusedVersions();
  queue.add({ kind: 'cleanup', key: 'cleanup' });
  await settled();
  // The last two are kept for the summary of changes.
  expect(numbers()).toEqual([2, 3, 5, 7, 8]);
  expect(await store.list()).toHaveLength(5);
  expect((await storage.measure()).unusedVersions).toEqual({ count: 0, size: 0 });
});
