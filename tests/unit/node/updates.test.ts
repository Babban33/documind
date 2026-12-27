import { mkdir, rename, rm, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { chunks, documentVersions, jobs, segments } from '../../../src/core/db/schema';
import { FolderWatcher } from '../../../src/core/library/folder-watcher';
import { KeywordIndex } from '../../../src/core/search/keyword-index';
import { pagesParser, setUpLibrary } from './library-set-up';

/** The library as short lines, such as `source/a/one.txt 2` for the second version. */
const describe = ({ documents }: Awaited<ReturnType<typeof setUpLibrary>>) =>
  documents()
    .map(
      ({ folderPath, name, versionNumber, sourceMissing }) =>
        `${folderPath}/${name} ${versionNumber}${sourceMissing ? ' missing' : ''}`,
    )
    .sort();

test('finds added, changed and deleted files, and leaves the others alone', async () => {
  const set = await setUpLibrary();
  await set.write('a/same.txt', 'same');
  await set.write('a/changed.txt', 'before');
  const deleted = await set.write('deleted.txt', 'deleted');
  await set.add(set.source);
  set.db.delete(jobs).run();

  await set.write('a/changed.txt', 'after the change');
  await set.write('new/added.txt', 'added');
  await rm(deleted);
  await set.look();
  expect(describe(set)).toEqual([
    'source/a/changed.txt 2',
    'source/a/same.txt 1',
    'source/deleted.txt 1 missing',
    'source/new/added.txt 1',
  ]);
  const imported = set.db
    .select()
    .from(jobs)
    .all()
    .filter(({ kind }) => kind === 'import');
  expect(imported).toHaveLength(2);

  await set.write('deleted.txt', 'deleted');
  await set.look();
  expect(describe(set)).toContain('source/deleted.txt 1');
});

test('also looks at documents that were added without their folder', async () => {
  const set = await setUpLibrary();
  const first = await set.write('one.txt', 'one');
  const second = await set.write('two.txt', 'two');
  await set.add(first, second);
  await set.write('one.txt', 'one is longer');
  await rm(second);
  await set.look();
  expect(describe(set)).toEqual(['/one.txt 2', '/two.txt 1 missing']);
});

test('a moved or renamed file stays the same document', async () => {
  const set = await setUpLibrary();
  await set.write('a/one.txt', 'one');
  await set.write('old/two.txt', 'two');
  await set.add(set.source);
  const ids = () =>
    set
      .documents()
      .map(({ id }) => id)
      .sort();
  const before = ids();

  await mkdir(join(set.source, 'b'));
  await rename(join(set.source, 'a', 'one.txt'), join(set.source, 'b', 'ONE.txt'));
  await rename(join(set.source, 'old'), join(set.source, 'new'));
  await set.look();
  expect(describe(set)).toEqual(['source/b/ONE.txt 1', 'source/new/two.txt 1']);
  expect(ids()).toEqual(before);
  expect(set.issues()).toEqual([]);
  // The folder `a` still exists, but `old` does not. The job of a moved file is deleted together
  // with its temporary document, a moment before the job removes the folder.
  await vi.waitFor(() => {
    const names = set.library.folders().map(({ name }) => name);
    expect(names.sort()).toEqual(['a', 'b', 'new', 'source']);
  });
});

test('changing only the case of a name keeps the document', async () => {
  const set = await setUpLibrary();
  const path = await set.write('notes.txt', 'text');
  await set.add(set.source);
  await rename(path, join(set.source, 'Notes.txt'));
  await set.look();
  expect(describe(set)).toEqual(['source/Notes.txt 1']);
  expect(set.issues()).toEqual([]);
});

test('a copy takes the place of a deleted original', async () => {
  const set = await setUpLibrary();
  const original = await set.write('a-original.txt', 'same');
  await set.write('b-copy.txt', 'same');
  await set.add(set.source);
  expect(set.issues()).toEqual([['b-copy.txt', 'DUPLICATE', 'a-original.txt']]);
  await set.look();
  expect(describe(set)).toEqual(['source/a-original.txt 1']);
  await rm(original);
  await set.look();
  expect(describe(set)).toEqual(['source/b-copy.txt 1']);
});

test('does not bring back what the user removed, unless it is added again', async () => {
  const set = await setUpLibrary();
  const path = await set.write('a/one.txt', 'one');
  await set.write('a/two.txt', 'two');
  await set.write('b/three.txt', 'three');
  await set.add(set.source);
  const [one] = set.documents();
  set.library.remove([one?.id ?? 0]);
  set.library.removeFolder(set.library.folders().find(({ name }) => name === 'b')?.id ?? 0);
  await set.write('a/one.txt', 'one with changes');
  await set.look();
  expect(describe(set)).toEqual(['source/a/two.txt 1']);

  await set.add(path);
  expect(describe(set)).toEqual(['/one.txt 1', 'source/a/two.txt 1']);
  await set.add(set.source);
  expect(describe(set)).toHaveLength(3);
});

test('reports a file once, and tries it again after it changed', async () => {
  const set = await setUpLibrary();
  await set.write('bad.pdf', 'not a PDF');
  await set.write('program.exe', 'MZ');
  await set.add(set.source);
  expect(set.issues()).toHaveLength(2);
  set.library.clearIssues();
  await set.look();
  expect(set.issues()).toEqual([]);

  await set.write('bad.pdf', '%PDF-1.7 now it is one');
  await set.look();
  expect(describe(set)).toEqual(['source/bad.pdf 1']);
});

test('a missing folder keeps its documents', async () => {
  const set = await setUpLibrary();
  await set.write('drive/one.txt', 'one');
  const drive = join(set.source, 'drive');
  await set.add(drive);
  await rename(drive, join(set.source, 'elsewhere'));
  await set.look();
  expect(describe(set)).toEqual(['drive/one.txt 1 missing']);
  await rename(join(set.source, 'elsewhere'), drive);
  await set.look();
  expect(describe(set)).toEqual(['drive/one.txt 1']);
  expect(set.issues()).toEqual([]);
});

test('changing one page creates vectors only for that page', async () => {
  const embedded: string[] = [];
  const set = await setUpLibrary({ chunks: true, parsers: pagesParser(), embedded });
  const pages = Array.from({ length: 20 }, (_, index) => `Text of page ${index}`);
  await set.write('report.txt', pages.join('\n\n'));
  await set.add(set.source);
  expect(embedded).toHaveLength(20);

  embedded.length = 0;
  pages[7] = 'Something else';
  pages.unshift('A new first page');
  await set.write('report.txt', pages.join('\n\n'));
  await set.look();
  expect(embedded).toEqual(['A new first page', 'Something else']);
  expect(set.db.select().from(chunks).all()).toHaveLength(21);
});

test('search shows the old version until the new one is complete, also after a restart', async () => {
  const gate = { opened: Promise.resolve(), reached: () => undefined as void };
  const set = await setUpLibrary({
    chunks: true,
    parsers: pagesParser(() => {
      gate.reached();
      return gate.opened;
    }),
  });
  await set.write('plan.txt', 'old alpha\n\nold beta');
  await set.add(set.source);
  const found = () =>
    ['old', 'new'].map((word) => new KeywordIndex(set.db).search(`"${word}"`, {}, 10).length);
  expect(found()).toEqual([2, 0]);

  const open = Promise.withResolvers<void>();
  gate.opened = open.promise;
  const reached = new Promise<void>((resolve) => (gate.reached = resolve));
  await set.write('plan.txt', 'new alpha\n\nnew beta\n\nnew gamma');
  set.scanner.lookForAllChanges();
  await reached;
  // A part of the new text is already stored.
  expect(set.db.select().from(segments).all()).toHaveLength(5);
  expect(found()).toEqual([2, 0]);

  const stopped = set.queue.stop();
  open.resolve();
  await stopped;
  expect(found()).toEqual([2, 0]);
  set.queue.start();
  await set.settled();
  expect(found()).toEqual([0, 3]);
  expect(set.db.select().from(documentVersions).all()).toHaveLength(2);
  expect(set.db.select().from(segments).all()).toHaveLength(5);
});

test('notices a change of a file that keeps its size', async () => {
  const set = await setUpLibrary();
  const path = await set.write('one.txt', 'aaa');
  await set.add(set.source);
  await set.write('one.txt', 'bbb');
  await utimes(path, new Date(), new Date(Date.now() + 5000));
  await set.look();
  expect(describe(set)).toEqual(['source/one.txt 2']);
});

test('watches folders while the application runs', async () => {
  const set = await setUpLibrary();
  await set.write('a/one.txt', 'one');
  await set.add(set.source);
  const onChange = vi.fn((paths: string[]) => {
    paths.forEach((path) => set.scanner.lookForChanges(path));
  });
  const watcher = new FolderWatcher({
    ownFolder: join(set.source, 'own-data'),
    onChange,
    onError: () => undefined,
    quietMs: 100,
  });
  onTestFinished(() => watcher.close());
  watcher.update([set.source]);
  // Some systems first go through all folders.
  await new Promise((resolve) => setTimeout(resolve, 300));

  await set.write('own-data/library.db', 'changes often');
  await set.write('a/~$one.docx', 'temporary');
  await new Promise((resolve) => setTimeout(resolve, 500));
  const before = onChange.mock.calls.flat(2).filter((path) => path.includes('own-data'));
  expect(before).toEqual([]);

  await set.write('a/one.txt', 'one is longer');
  await set.write('new/deep/two.txt', 'two');
  await vi.waitFor(
    () => expect(describe(set)).toEqual(['source/a/one.txt 2', 'source/new/deep/two.txt 1']),
    { timeout: 10_000 },
  );

  watcher.update([]);
  onChange.mockClear();
  await set.write('a/three.txt', 'three');
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(onChange).not.toHaveBeenCalled();
}, 20_000);

test('the first of several equal files is the document, whatever order the disk lists them in', async () => {
  const set = await setUpLibrary();
  const names = ['c', 'a', 'e', 'b', 'd', 'f'].map((name) => `${name}.txt`);
  for (const name of names) await set.write(name, 'same');
  await set.add(set.source);
  expect(describe(set)).toEqual(['source/a.txt 1']);
  expect(set.issues()).toHaveLength(5);
});
