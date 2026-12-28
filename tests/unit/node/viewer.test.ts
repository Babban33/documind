import { createCanvas, loadImage } from '@napi-rs/canvas';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { expect, test, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { documents, documentVersions, segments } from '../../../src/core/db/schema';
import { DocumentViewer, type ViewerOptions } from '../../../src/core/library/viewer';
import { readPictureSize } from '../../../src/parser/picture';
import { drawPage, readCells } from '../../../src/parser/viewer';
import { columnName, parseRange } from '../../../src/shared/domain/cells';
import { findPassage } from '../../../src/shared/domain/viewer';
import { setUpLibrary } from './library-set-up';
import { buildPdf } from './pdf-builder';
import { temporaryFolder } from './temporary-folder';

const save = async (content: Buffer | string) => {
  const path = join(temporaryFolder(), 'file');
  await writeFile(path, content);
  return path;
};

test('column names and ranges match spreadsheet programs', () => {
  expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  expect(parseRange('B2:AA10')).toEqual({
    firstRow: 1,
    lastRow: 9,
    firstColumn: 1,
    lastColumn: 26,
  });
  expect(parseRange('C3')).toEqual({ firstRow: 2, lastRow: 2, firstColumn: 2, lastColumn: 2 });
  expect(parseRange('3C')).toBeUndefined();
});

test('finds a passage also when its line breaks differ', () => {
  const text = 'Total (net):\n$100 was\n  paid.';
  expect(findPassage(text, '$100 was')).toEqual({ start: 13, end: 21 });
  expect(findPassage(text, 'Total (net): $100 was paid.')).toEqual({ start: 0, end: text.length });
  expect(findPassage(text, 'not there')).toBeUndefined();
  expect(findPassage(text, ' ')).toBeUndefined();
});

test('draws one page of a PDF file and reports a page that does not exist', async () => {
  const path = await save(buildPdf([{}, { texts: [{ x: 50, y: 700, text: 'HELLO', size: 90 }] }]));
  const empty = await drawPage({ path, type: 'pdf', page: 1, width: 300 });
  const drawn = await drawPage({ path, type: 'pdf', page: 2, width: 300 });
  expect(drawn).toMatchObject({ width: 300, height: 400 });
  expect(drawn.image.length).toBeGreaterThan(empty.image.length);
  await expect(drawPage({ path, type: 'pdf', page: 3, width: 300 })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

test('draws images smaller, but never larger', async () => {
  const canvas = createCanvas(400, 200);
  for (const type of ['png', 'jpeg', 'webp'] as const) {
    const content = type === 'png' ? canvas.toBuffer('image/png') : await canvas.encode(type);
    expect(readPictureSize(content)).toEqual({ width: 400, height: 200 });
    const path = await save(content);
    const small = await drawPage({ path, type: 'image', page: 1, width: 100 });
    expect(small).toMatchObject({ width: 100, height: 50 });
    expect(await loadImage(Buffer.from(small.image))).toMatchObject({ width: 100, height: 50 });
    const large = await drawPage({ path, type: 'image', page: 1, width: 4000 });
    expect(large).toMatchObject({ width: 400, height: 200 });
  }
});

test('refuses images that are damaged or would fill the memory', async () => {
  const content = createCanvas(4, 4).toBuffer('image/png');
  const draw = async (image: Buffer) =>
    drawPage({ path: await save(image), type: 'image', page: 1, width: 100 });
  await expect(draw(content.subarray(0, 18))).rejects.toMatchObject({ code: 'FILE_DAMAGED' });
  const huge = Buffer.from(content);
  huge.writeUInt32BE(60_000, 16);
  huge.writeUInt32BE(60_000, 20);
  await expect(draw(huge)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
});

test('reads a part of a sheet as formatted text', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['only']]), 'First');
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', null, 'Share'],
    ['a', null, 0.125],
    ['b', null, 0.5],
  ]);
  for (const cell of ['C2', 'C3']) (sheet[cell] as XLSX.CellObject).z = '0.0%';
  XLSX.utils.book_append_sheet(book, sheet, 'Second');
  const path = await save(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer);

  const input = { path, type: 'xlsx' as const, firstRow: 0, rowCount: 10 };
  expect(await readCells({ ...input, sheet: undefined })).toEqual({
    sheets: ['First', 'Second'],
    sheet: 'First',
    rowCount: 1,
    columnCount: 1,
    rows: [['only']],
  });
  expect(await readCells({ ...input, sheet: 'Second', firstRow: 1, rowCount: 1 })).toEqual({
    sheets: ['First', 'Second'],
    sheet: 'Second',
    rowCount: 3,
    columnCount: 3,
    rows: [['a', '', '12.5%']],
  });
  await expect(readCells({ ...input, sheet: 'Third' })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
});

async function setUpViewer(options: Partial<ViewerOptions> = {}) {
  const set = await setUpLibrary();
  const stop = vi.fn(() => Promise.resolve());
  const copiesFolder = join(temporaryFolder(), 'opened');
  const viewer = new DocumentViewer({
    db: set.db,
    store: set.store,
    library: set.library,
    copiesFolder,
    parser: { call: () => new Promise<never>(() => undefined), stop },
    ...options,
  });
  await viewer.prepare();
  return { ...set, viewer, stop, copiesFolder };
}

test('opens the version that search uses, and older versions on request', async () => {
  const { db, viewer, write, add } = await setUpViewer();
  await add(await write('notes.md', 'First'));
  await add(await write('notes.md', 'Second version'));
  const [document] = db.select().from(documents).all();
  const [old] = db.select().from(documentVersions).all();
  const documentId = document?.id ?? 0;
  for (const [ordinal, start] of [1, 10, 30].entries()) {
    const location = { kind: 'lines' as const, start, end: start + 5, headings: [] };
    db.insert(segments)
      .values({ versionId: old?.id ?? 0, ordinal, text: `Line ${start}`, location })
      .run();
  }

  expect(viewer.open(documentId)).toMatchObject({ versionNumber: 2, isOutdated: false });
  expect(viewer.open(documentId, 1)).toMatchObject({ isOutdated: true, segmentCount: 3 });
  const target = { kind: 'lines' as const, start: 12, end: 13, headings: [] };
  expect(viewer.open(documentId, 1, target).targetSegment).toBe(1);
  expect(viewer.segments({ documentId, versionNumber: 1 }, 1, 1)).toEqual([
    { text: 'Line 10', location: { kind: 'lines', start: 10, end: 15, headings: [] } },
  ]);

  db.update(documents)
    .set({ currentVersionId: old?.id ?? 0 })
    .run();
  expect(viewer.open(documentId).versionNumber).toBe(1);
  expect(() => viewer.open(documentId, 9)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
});

test('other applications get a copy and cannot change the stored document', async () => {
  const { db, store, viewer, write, add } = await setUpViewer();
  await add(await write('notes.txt', 'Original'));
  const [document] = db.select().from(documents).all();
  const [version] = db.select().from(documentVersions).all();
  const copy = await viewer.exportCopy({ documentId: document?.id ?? 0, versionNumber: 1 });
  expect(basename(copy)).toBe('notes.txt');
  expect((await stat(copy)).mode & 0o222).toBe(0);

  await chmod(copy, 0o666);
  await writeFile(copy, 'Changed');
  expect(await readFile(store.pathOf(version?.blobHash ?? ''), 'utf8')).toBe('Original');

  await chmod(copy, 0o444);
  await viewer.prepare();
  await expect(stat(copy)).rejects.toThrow();
});

test.each([
  ['..\\..\\Startup\\run.bat', 'run.bat.txt'],
  ['../../run.sh', 'run.sh.txt'],
  ['C:\\Windows\\notes.txt', 'notes.txt'],
  // The marks turn the end of the name around, so that it looks like "invoice_exe.txt".
  ['invoice_\u202etxt.exe', 'invoice_txt.exe.txt'],
  ['page.html', 'page.html.txt'],
  ['notes.txt.lnk. ', 'notes.txt.lnk.txt'],
  ['', 'document.txt'],
  ['..', 'document.txt'],
])('a copy of "%s" is a text file in its own folder', async (name, expected) => {
  const { db, viewer, write, add, copiesFolder } = await setUpViewer();
  await add(await write('notes.txt', 'Original'));
  // The file system gives no such names, but a restored backup can.
  db.update(documents).set({ name }).run();
  const copy = await viewer.exportCopy({ documentId: 1, versionNumber: 1 });
  expect(basename(copy)).toBe(expected);
  expect(relative(copiesFolder, copy).split(sep)).toHaveLength(2);
});

test('stops the process when a page takes too long', async () => {
  let fail: (error: Error) => void = () => undefined;
  const stop = vi.fn(() => {
    fail(new Error('stopped'));
    return Promise.resolve();
  });
  const { db, viewer, write, add } = await setUpViewer({
    timeLimitMs: 20,
    parser: {
      call: () =>
        new Promise<never>((_resolve, reject) => {
          fail = reject;
        }),
      stop,
    },
  });
  await add(await write('page.pdf', buildPdf([{}])));
  const [document] = db.select().from(documents).all();
  const version = { documentId: document?.id ?? 0, versionNumber: 1 };
  await expect(viewer.page(version, 1, 500)).rejects.toMatchObject({ code: 'TIMED_OUT' });
  expect(stop).toHaveBeenCalledOnce();
});
