import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { documents as documentsTable, folders } from '../../../src/core/db/schema';
import { isInside } from '../../../src/core/library/folder-scanner';
import { setUpLibrary } from './library-set-up';

test('keeps the folder structure, including empty folders', async () => {
  const { source, write, add, library, documents } = await setUpLibrary();
  await write('top.txt', 'top');
  await write('a/one.txt', 'one');
  await write('a/deep/er/two.md', 'two');
  await mkdir(join(source, 'empty'));

  expect(await add(source)).toEqual({ added: 0, folders: 1, rejected: 0 });
  expect(documents().map(({ name, folderPath }) => `${folderPath}/${name}`)).toEqual([
    'source/a/one.txt',
    'source/top.txt',
    'source/a/deep/er/two.md',
  ]);
  const paths = library.folderPaths();
  expect(library.folders().map(({ id, total }) => [paths.get(id), total])).toEqual([
    ['source/a', 2],
    ['source/a/deep', 1],
    ['source/empty', 0],
    ['source/a/deep/er', 1],
    ['source', 3],
  ]);
});

test('reports a folder only when a person adds it for the first time', async () => {
  const onNewFolder = vi.fn();
  const { source, write, add, look } = await setUpLibrary({ onNewFolder });
  await write('a/b/one.txt', 'one');
  await add(source);
  expect(onNewFolder.mock.calls).toEqual([[1]]);
  await write('c/two.txt', 'two');
  await look();
  await add(source);
  expect(onNewFolder).toHaveBeenCalledTimes(1);
});

test('skips files it cannot use and continues', async () => {
  const { source, write, add, documents, issues } = await setUpLibrary();
  await write('bad.pdf', 'not a PDF');
  await write('program.exe', 'MZ');
  await write('.hidden.txt', 'hidden');
  await write('~$draft.docx', 'lock');
  await write('own-data/originals/file.txt', 'own');
  await write('good.txt', 'good');
  await add(source);
  expect(documents().map(({ name }) => name)).toEqual(['good.txt']);
  expect(issues().sort()).toEqual([
    ['bad.pdf', 'CONTENT_MISMATCH', null],
    ['program.exe', 'UNSUPPORTED_TYPE', null],
  ]);
});

test('scanning again finds only new and changed files', async () => {
  const { db, source, write, add, documents } = await setUpLibrary();
  await write('a/same.txt', 'same');
  await write('a/changed.txt', 'before');
  await add(source);
  await write('a/changed.txt', 'after the change');
  await write('a/new.txt', 'new');
  await add(source);
  expect(documents().map(({ name, versionNumber }) => [name, versionNumber])).toEqual([
    ['changed.txt', 2],
    ['new.txt', 1],
    ['same.txt', 1],
  ]);
  expect(db.select().from(folders).all()).toHaveLength(2);
});

test('adding a larger folder keeps the documents of the folder inside it', async () => {
  const { source, write, add, documents } = await setUpLibrary();
  const file = await write('a/b/file.txt', 'text');
  await add(file);
  await add(join(source, 'a', 'b'));
  expect(documents()).toMatchObject([{ name: 'file.txt', folderPath: 'b' }]);
  await add(source);
  expect(documents()).toMatchObject([{ name: 'file.txt', folderPath: 'source/a/b' }]);
  await add(join(source, 'a', 'b'));
  expect(documents()).toMatchObject([{ name: 'file.txt', folderPath: 'source/a/b' }]);
});

test('does not follow links out of the folder, or in circles', async () => {
  const { source, write, add, documents, issues } = await setUpLibrary();
  await write('outside/secret.txt', 'secret');
  await write('chosen/file.txt', 'text');
  const chosen = join(source, 'chosen');
  // Windows lets every user create junctions. Other systems ignore the type.
  await symlink(join(source, 'outside'), join(chosen, 'way-out'), 'junction');
  await symlink(chosen, join(chosen, 'circle'), 'junction');
  await add(chosen);
  expect(documents().map(({ name }) => name)).toEqual(['file.txt']);
  expect(issues()).toEqual([['way-out', 'LINK_OUTSIDE', null]]);
});

test('scans 10,000 files without blocking other work for long', async () => {
  // Copying is not part of the scan.
  const { db, source, importer } = await setUpLibrary({ importLimit: 0 });
  for (let folder = 0; folder < 100; folder++) {
    const path = join(source, `folder-${folder}`);
    await mkdir(path);
    const files = Array.from({ length: 100 }, (_, index) =>
      writeFile(join(path, `file-${index}.txt`), `${folder} ${index}`),
    );
    await Promise.all(files);
  }

  let longestDelay = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    longestDelay = Math.max(longestDelay, performance.now() - last);
    last = performance.now();
  }, 10);
  await importer.importPaths([source]);
  const count = () => db.$count(documentsTable);
  while ((await count()) < 10_000) await new Promise((resolve) => setTimeout(resolve, 20));
  clearInterval(timer);
  // Other tests run at the same time, so allow for a busy computer.
  expect(longestDelay).toBeLessThan(1000);
}, 60_000);

test('recognises paths inside a folder', () => {
  const folder = join('/data', 'files');
  expect(isInside(folder, folder)).toBe(true);
  expect(isInside(folder, join(folder, 'a', 'b'))).toBe(true);
  expect(isInside(folder, join('/data', 'files-2'))).toBe(false);
  expect(isInside(folder, '/data')).toBe(false);
});
