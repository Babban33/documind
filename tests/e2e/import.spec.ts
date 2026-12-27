import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { buildPdf } from '../unit/node/pdf-builder';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { expect, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'documind-files-'));
    await mkdir(join(folder, 'reports', 'empty'), { recursive: true });
    await writeFile(join(folder, 'notes.txt'), 'Meeting notes');
    await writeFile(join(folder, 'copy.txt'), 'Meeting notes');
    await writeFile(join(folder, 'plan.md'), '# Plan');
    await writeFile(join(folder, 'tool.exe'), 'MZ');
    await writeFile(join(folder, 'reports', 'sales.csv'), 'year,total\n2025,10');
    const word = new JSZip()
      .file('[Content_Types].xml', '<Types/>')
      .file(
        'word/document.xml',
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          '<w:body><w:p><w:r><w:t>Letter</w:t></w:r></w:p></w:body></w:document>',
      );
    await writeFile(
      join(folder, 'reports', 'letter.docx'),
      await word.generateAsync({ type: 'nodebuffer' }),
    );
    const book = XLSX.utils.book_new(XLSX.utils.aoa_to_sheet([['a', 1]]), 'Sheet');
    for (const type of ['xlsx', 'xls'] as const) {
      await writeFile(
        join(folder, 'reports', type === 'xlsx' ? 'new.xlsx' : 'old.xls'),
        XLSX.write(book, { type: 'buffer', bookType: type }) as Buffer,
      );
    }
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

/** Answers the system's file dialog, which a test cannot click. */
const choose = (app: ElectronApplication, filePaths: string[]) =>
  app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: paths.length === 0, filePaths: paths });
  }, filePaths);

test('adds chosen files, explains problems and removes a document', async ({
  app,
  window,
  files,
}) => {
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(
    app,
    ['notes.txt', 'copy.txt', 'plan.md', 'tool.exe'].map((name) => join(files, name)),
  );
  await window.getByRole('button', { name: 'Add files' }).click();

  const documents = window.getByRole('table', { name: 'Documents' });
  await expect(documents.getByText('notes.txt')).toBeVisible();
  await expect(documents.getByText('plan.md')).toBeVisible();
  await expect(window.getByText('2 files were not added.')).toBeVisible();

  await window.getByRole('button', { name: 'Show reasons' }).click();
  const dialog = window.getByRole('dialog');
  await expect(dialog.getByText('It is stored as notes.txt.')).toBeVisible();
  await expect(dialog.getByText('DocuMind cannot read this type of file.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Clear list' }).click();
  await expect(window.getByText('2 files were not added.')).toBeHidden();

  await window.getByRole('button', { name: 'Actions for notes.txt' }).click();
  await window.getByRole('menuitem', { name: 'Remove' }).click();
  await window.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(documents.getByText('notes.txt')).toBeHidden();
  await expect(documents.getByText('plan.md')).toBeVisible();
});

test('reads PDF files in the parser process and explains damaged ones', async ({
  app,
  window,
  files,
}) => {
  const texts = [{ x: 50, y: 700, text: 'Text inside a real PDF file' }];
  await writeFile(join(files, 'report.pdf'), buildPdf([{ texts }]));
  await writeFile(join(files, 'secret.pdf'), buildPdf([{ texts }], { encrypted: true }));
  await writeFile(join(files, 'broken.pdf'), '%PDF-1.7 nothing else');
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(
    app,
    ['report.pdf', 'secret.pdf', 'broken.pdf'].map((name) => join(files, name)),
  );
  await window.getByRole('button', { name: 'Add files' }).click();
  const row = (name: string) => window.getByRole('row').filter({ hasText: name });
  await expect(row('report.pdf')).toContainText('Text read');
  await expect(row('secret.pdf')).toContainText('The file is protected with a password.');
  await expect(row('broken.pdf')).toContainText('The file is damaged and could not be read.');
});

test('adds a folder with everything inside it', async ({ app, window, files }) => {
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  const documents = window.getByRole('table', { name: 'Documents' });
  const names = ['plan.md', 'sales.csv', 'letter.docx', 'new.xlsx', 'old.xls'];
  for (const name of names) {
    await expect(documents.getByRole('row').filter({ hasText: name })).toContainText('Text read');
  }
  await expect(window.getByText('2 files were not added.')).toBeVisible();
});

test('adds dropped files', async ({ window, files }) => {
  await window.getByRole('button', { name: 'Library' }).click();
  await expect(window.getByText('No documents yet')).toBeVisible();

  // Only files that the browser itself opened carry a path, as with a real drop.
  await window.evaluate(`document.body.append(Object.assign(document.createElement('input'),
    { type: 'file', id: 'test-files' }))`);
  await window.locator('#test-files').setInputFiles(join(files, 'plan.md'));
  await window.evaluate(`{
    const data = new DataTransfer();
    data.items.add(document.querySelector('#test-files').files[0]);
    const target = document.querySelector('main h1');
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    }
  }`);
  await expect(window.getByRole('table', { name: 'Documents' }).getByText('plan.md')).toBeVisible();
});

test('the interface cannot invent a path', async ({ window }) => {
  const result = await window.evaluate(`{
    const file = new File(['text'], 'plan.md');
    Object.defineProperty(file, 'path', { value: 'C:/Windows/win.ini' });
    documind.importDropped([file]);
  }`);
  expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
});
