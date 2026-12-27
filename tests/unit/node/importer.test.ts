import { mkdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { ContentStore } from '../../../src/core/db/content-store';
import { openDatabase } from '../../../src/core/db/database';
import { documentVersions, jobs } from '../../../src/core/db/schema';
import { JobQueue } from '../../../src/core/jobs/queue';
import { Importer } from '../../../src/core/library/importer';
import { Library } from '../../../src/core/library/library';
import { temporaryFolder } from './temporary-folder';

async function setUp() {
  const folder = temporaryFolder();
  const source = join(folder, 'source');
  await mkdir(source);
  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());
  const store = new ContentStore(join(folder, 'originals'));
  await store.prepare();
  const library = new Library(db, store);
  const importer = new Importer({ db, store, queue: () => queue });
  const queue: JobQueue = new JobQueue({
    db,
    handlers: {
      import: importer.importJob,
      cleanup: { lane: 'files', run: () => library.removeUnusedContent() },
    },
    laneLimit: () => 1,
    onChange: () => undefined,
    onUnexpectedError: (_job, error) => {
      throw error;
    },
    retryDelayMs: 1,
  });
  queue.start();
  const settled = () =>
    vi.waitFor(() => {
      const active = db
        .select()
        .from(jobs)
        .all()
        .filter(({ kind, status }) => kind !== 'extract' && /queued|running/.test(status));
      expect(active).toEqual([]);
    });
  const write = async (name: string, content: string | Buffer) => {
    const path = join(source, name);
    await writeFile(path, content);
    return path;
  };
  const add = async (...paths: string[]) => {
    const result = await importer.importPaths(paths);
    await settled();
    return result;
  };
  const documents = () => library.documents({}, 0, 100).items;
  const issues = () =>
    library.issues().map(({ name, error, relatedName }) => [name, error.code, relatedName]);
  return { db, source, store, library, importer, queue, settled, write, add, documents, issues };
}

test('stores several files and queues them for reading', async () => {
  const { db, write, add, documents, issues, store } = await setUp();
  const result = await add(
    await write('a.txt', 'first'),
    await write('b.MD', '# second'),
    await write('c.pdf', '%PDF-1.7 third'),
  );
  expect(result).toEqual({ added: 3, folders: 0, rejected: 0 });
  expect(
    documents().map(({ name, type, status, versionNumber }) => [name, type, status, versionNumber]),
  ).toEqual([
    ['a.txt', 'txt', 'imported', 1],
    ['b.MD', 'markdown', 'imported', 1],
    ['c.pdf', 'pdf', 'imported', 1],
  ]);
  expect(await store.list()).toHaveLength(3);
  expect(
    db
      .select()
      .from(jobs)
      .all()
      .filter(({ kind }) => kind === 'extract'),
  ).toHaveLength(3);
  expect(issues()).toEqual([]);
});

test('explains why a file is not added, and adds the others', async () => {
  const { write, add, documents, issues, source, store } = await setUp();
  const oleHeader = Buffer.from('d0cf11e0a1b11ae1', 'hex');
  await add(
    await write('program.exe', 'MZ'),
    await write('renamed.pdf', 'plain text'),
    await write('binary.txt', Buffer.from([1, 0, 2])),
    await write('empty.csv', ''),
    await write('locked.docx', oleHeader),
    join(source, 'missing.pdf'),
    await write('good.txt', 'good'),
  );
  expect(documents().map(({ name }) => name)).toEqual(['good.txt']);
  expect(issues().sort()).toEqual([
    ['binary.txt', 'CONTENT_MISMATCH', null],
    ['empty.csv', 'FILE_EMPTY', null],
    ['locked.docx', 'FILE_ENCRYPTED', null],
    ['missing.pdf', 'FILE_UNREADABLE', null],
    ['program.exe', 'UNSUPPORTED_TYPE', null],
    ['renamed.pdf', 'CONTENT_MISMATCH', null],
  ]);
  expect(await store.list()).toHaveLength(1);
});

test('reports duplicates and unchanged files', async () => {
  const { write, add, documents, issues } = await setUp();
  const original = await write('original.txt', 'same');
  await add(original, await write('copy.txt', 'same'));
  expect(await add(original)).toEqual({ added: 0, folders: 0, rejected: 1 });
  expect(documents().map(({ name }) => name)).toEqual(['original.txt']);
  expect(issues()).toEqual([
    ['original.txt', 'ALREADY_IMPORTED', null],
    ['copy.txt', 'DUPLICATE', 'original.txt'],
  ]);
});

test('a changed file becomes a new version, and an unreadable change keeps the old one', async () => {
  const { db, write, add, documents, issues } = await setUp();
  const path = await write('notes.txt', 'one');
  await add(path);
  await write('notes.txt', 'two, longer');
  await add(path);
  expect(documents()[0]).toMatchObject({ versionNumber: 2, status: 'imported' });

  await write('notes.txt', Buffer.from([0, 0, 0]));
  await add(path);
  expect(documents()[0]).toMatchObject({ versionNumber: 2, status: 'imported' });
  expect(issues()).toEqual([['notes.txt', 'CONTENT_MISMATCH', null]]);

  // The same content with a new date is not a new version.
  await write('notes.txt', 'two, longer');
  await utimes(path, new Date(), new Date(2020, 1, 1));
  await add(path);
  expect(db.select().from(documentVersions).all()).toHaveLength(2);
  expect(issues()).toEqual([]);
});

test('removing documents deletes stored content that nothing else uses', async () => {
  const { write, add, documents, library, queue, settled, store } = await setUp();
  await add(await write('a.txt', 'first'), await write('b.txt', 'second'));
  library.remove([documents()[0]?.id ?? 0]);
  queue.add({ kind: 'cleanup', key: 'cleanup' });
  await settled();
  expect(documents().map(({ name }) => name)).toEqual(['b.txt']);
  expect(await store.list()).toHaveLength(1);
});

test('a chosen link imports the file it points to', async ({ skip }) => {
  const { write, add, documents, source } = await setUp();
  const target = await write('target.txt', 'content');
  const link = join(source, 'link.txt');
  // Windows allows links only with a special right.
  await symlink(target, link).catch(() => skip());
  await add(link);
  expect(documents().map(({ name }) => name)).toEqual(['target.txt']);
});

test('processing again uses the stored copy', async () => {
  const { db, write, add, documents, importer } = await setUp();
  const path = await write('a.txt', 'first');
  await add(path);
  await rm(path);
  db.delete(jobs).run();
  importer.reprocess([documents()[0]?.id ?? 0]);
  expect(db.select().from(jobs).all()).toMatchObject([{ kind: 'extract', status: 'queued' }]);
});
