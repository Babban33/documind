import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { expect } from '@playwright/test';
import { utils, write } from 'xlsx';
import type { DocumentPage } from '../../src/shared/domain/library';
import type { SearchResponse } from '../../src/shared/domain/search';
import { buildDocx, paragraph } from '../unit/node/docx-builder';
import { buildPdf } from '../unit/node/pdf-builder';
import type { PackagedApp } from './application';

/** For each document, a word that only its own reader can find, and the reader that it needs. */
const words = {
  'letter.docx': 'marmalade',
  'invoice.pdf': 'telescope',
  'orders.xlsx': 'saxophone',
  'prices.csv': 'cinnamon',
  'notes.md': 'lighthouse',
  'scan.png': '48213',
};

async function writeDocuments(): Promise<string[]> {
  const canvas = createCanvas(900, 300);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 900, 300);
  context.fillStyle = 'black';
  context.font = '40px sans-serif';
  context.fillText('Invoice number 48213', 60, 120);
  const book = utils.book_new();
  const rows = [
    ['Product', 'Amount'],
    ['saxophone', 5],
    ['drum', 7],
  ];
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Orders');

  const contents: Record<keyof typeof words, string | Buffer> = {
    'letter.docx': await buildDocx(paragraph('Please bring marmalade.')),
    'invoice.pdf': buildPdf([{ texts: [{ x: 50, y: 700, text: 'One telescope costs 1310' }] }]),
    'orders.xlsx': write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    'prices.csv': 'Spice,Price\ncinnamon,3\npepper,2\n',
    'notes.md': '# Travel\n\nWe visited the lighthouse.\n',
    'scan.png': canvas.toBuffer('image/png'),
  };
  const folder = await mkdtemp(join(tmpdir(), 'documind-packaged-'));
  for (const [name, content] of Object.entries(contents)) {
    await writeFile(join(folder, name), content);
  }
  return Object.keys(contents).map((name) => join(folder, name));
}

/** Uses every reader, the text recognition, the database and the search. */
export async function useDocuments({ request, drop, window }: PackagedApp): Promise<void> {
  await drop(await writeDocuments());
  await expect
    .poll(async () => {
      const { items } = await request<DocumentPage>('documents.list', {
        filter: {},
        offset: 0,
        limit: 50,
      });
      return items.map(({ name, status }) => `${name} ${status}`).sort();
    })
    .toEqual(
      Object.keys(words)
        .map((name) => `${name} ready`)
        .sort(),
    );
  // Draws a page and shows its text in the interface.
  await window.getByRole('button', { name: 'Library', exact: true }).click();
  await window.getByRole('button', { name: 'invoice.pdf', exact: true }).click();
  const details = window.getByRole('complementary', { name: 'Document details' });
  await details.getByRole('button', { name: 'Open' }).click();
  await expect(window.locator('svg text', { hasText: 'telescope' })).toBeVisible();
}

/** Every document is there and can be found by its contents. */
export async function findDocuments({ request }: PackagedApp): Promise<void> {
  for (const [name, query] of Object.entries(words)) {
    const { results } = await request<SearchResponse>('search.run', {
      query,
      filter: {},
      limit: 5,
      mode: 'keyword',
    });
    expect(
      results.map(({ documentName }) => documentName),
      query,
    ).toEqual([name]);
  }
}

/** The process of the language model starts, finds its native files, and has no network. */
export async function checkEngine({ request }: PackagedApp): Promise<void> {
  expect(await request('hardware.get')).toMatchObject({ threads: expect.any(Number) });
  expect(await request('privacy.check')).toEqual({
    main: true,
    core: true,
    parser: true,
    ai: true,
  });
}
