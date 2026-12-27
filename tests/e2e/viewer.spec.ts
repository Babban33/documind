import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createCanvas } from '@napi-rs/canvas';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { buildPdf } from '../unit/node/pdf-builder';
import { choose, expect, test as base } from './application';

const lines = (count: number, special: number, text: string) =>
  Array.from({ length: count }, (_, i) => (i + 1 === special ? text : `Line ${i + 1} of the text`));

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    const pages = Array.from({ length: 12 }, (_, index) => ({
      texts: [
        { x: 50, y: 700, text: `This is page ${index + 1}` },
        { x: 50, y: 300, text: `The secret number is ${index * 7}` },
      ],
    }));
    await writeFile(join(folder, 'report.pdf'), buildPdf(pages));
    await writeFile(join(folder, 'notes.txt'), lines(900, 640, 'The meeting is moved.').join('\n'));
    const paragraphs = lines(400, 333, 'The contract ends in May.')
      .map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`)
      .join('');
    const word = new JSZip()
      .file('[Content_Types].xml', '<Types/>')
      .file(
        'word/document.xml',
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          `<w:body>${paragraphs}</w:body></w:document>`,
      );
    await writeFile(join(folder, 'letter.docx'), await word.generateAsync({ type: 'nodebuffer' }));
    const book = XLSX.utils.book_new(XLSX.utils.aoa_to_sheet([['Overview']]), 'Start');
    const rows = Array.from({ length: 500 }, (_, i) =>
      Array.from({ length: 30 }, (_value, c) => (i === 0 ? `Column ${c}` : i * 100 + c)),
    );
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Values');
    await writeFile(
      join(folder, 'book.xlsx'),
      XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    );
    const canvas = createCanvas(300, 200);
    canvas.getContext('2d').fillRect(20, 20, 100, 50);
    await writeFile(join(folder, 'photo.png'), canvas.toBuffer('image/png'));
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

/** Finds a passage and opens it at its source. */
const openResult = async (window: Page, query: string, name: string) => {
  await window.getByRole('navigation').getByRole('button', { name: 'Search' }).click();
  await window.getByRole('searchbox', { name: 'Search in documents' }).fill(query);
  await window.keyboard.press('Enter');
  await window.getByRole('list', { name: 'Results' }).getByRole('button', { name }).first().click();
};

test('shows the requested place in every format', async ({ app, window, files }) => {
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  const row = (name: string) => window.getByRole('row').filter({ hasText: name });
  for (const name of ['report.pdf', 'notes.txt', 'letter.docx', 'book.xlsx']) {
    await expect(row(name)).toContainText('Ready');
  }

  await test.step('PDF', async () => {
    await openResult(window, '"secret number is 56"', 'report.pdf');
    await expect(window.getByRole('img', { name: 'Page 9' })).toBeInViewport();
    await expect(window.getByTestId('highlight').first()).toBeInViewport();
    await expect(window.getByRole('spinbutton', { name: 'Page' })).toHaveValue('9');
    await window.getByRole('spinbutton', { name: 'Page' }).fill('2');
    await window.keyboard.press('Enter');
    await expect(window.getByRole('img', { name: 'Page 2' })).toBeInViewport();
    await window.getByRole('button', { name: 'Zoom in' }).click();
    await expect(window.getByRole('spinbutton', { name: 'Page' })).toHaveValue('2');
  });

  await test.step('plain text', async () => {
    await openResult(window, 'meeting moved', 'notes.txt');
    await expect(window.locator('mark')).toContainText('The meeting is moved.');
    await expect(window.locator('mark')).toBeInViewport();
  });

  await test.step('Word', async () => {
    await openResult(window, 'contract ends', 'letter.docx');
    await expect(window.locator('mark')).toContainText('The contract ends in May.');
    await expect(window.locator('mark')).toBeInViewport();
  });

  await test.step('spreadsheet', async () => {
    await openResult(window, '39925', 'book.xlsx');
    const marked = window.locator('[data-marked]');
    await expect(marked.filter({ hasText: '39900' })).toBeVisible();
    await expect(marked.first()).toBeInViewport();
    await window.getByLabel('Sheet').selectOption('Start');
    await expect(window.getByRole('gridcell', { name: 'Overview' })).toBeVisible();
  });

  await test.step('image', async () => {
    await window.getByRole('button', { name: 'Library' }).click();
    await window.getByRole('button', { name: 'photo.png', exact: true }).dblclick();
    await expect(window.getByRole('img', { name: 'photo.png' })).toBeInViewport();
  });

  await window.getByRole('button', { name: 'Back' }).click();
  await expect(window.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
});

test('opens a copy in another application', async ({ app, window, files }) => {
  await app.evaluate(({ shell }) => {
    shell.openPath = (path) => {
      Object.assign(globalThis, { openedPath: path });
      return Promise.resolve('');
    };
  });
  // In a small window, the details that the first click opens leave less space for the list.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(900, 650),
  );
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [join(files, 'notes.txt')]);
  await window.getByRole('button', { name: 'Add files' }).click();
  await expect(window.getByRole('row').filter({ hasText: 'notes.txt' })).toContainText('Ready');
  await window.getByRole('button', { name: 'notes.txt', exact: true }).dblclick();
  await expect(window.getByText('Line 1 of the text')).toBeVisible();
  await window.getByRole('button', { name: 'Open a copy' }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { openedPath?: string }).openedPath))
    .toMatch(/opened.*notes\.txt$/);
  const path = await app.evaluate(() => (globalThis as { openedPath?: string }).openedPath ?? '');
  expect(await readFile(path, 'utf8')).toBe(await readFile(join(files, 'notes.txt'), 'utf8'));
  expect(path).not.toContain('originals');
});
