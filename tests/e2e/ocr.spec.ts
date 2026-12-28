import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { buildPdf } from '../unit/node/pdf-builder';
import { choose, expect, test } from './application';

function drawText(text: string, width: number, height: number) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  context.fillStyle = 'black';
  context.font = '40px sans-serif';
  context.fillText(text, 60, 120);
  return canvas;
}

test('reads the scanned pages of a PDF file', async ({ app, window }) => {
  const folder = await mkdtemp(join(tmpdir(), 'documind-files-'));
  const picture = drawText('The scanned total is 7421', 1200, 1600);
  const scan = { content: await picture.encode('jpeg', 85), width: 1200, height: 1600 };
  const texts = [{ x: 50, y: 700, text: 'The digital total is 1310' }];
  await writeFile(join(folder, 'mixed.pdf'), buildPdf([{ texts }, { scan }]));

  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [join(folder, 'mixed.pdf')]);
  await window.getByRole('button', { name: 'Add files' }).click();
  await window.getByRole('button', { name: 'mixed.pdf', exact: true }).click();
  const details = window.getByRole('complementary', { name: 'Document details' });
  await expect(details).toContainText('Certainty of recognised text');
  await details.getByRole('button', { name: 'Open' }).click();
  await expect(window.locator('svg text', { hasText: 'The digital total is 1310' })).toBeVisible();
  await window.getByRole('spinbutton', { name: 'Page' }).fill('2');
  await window.keyboard.press('Enter');
  await expect(window.locator('svg text', { hasText: '7421' })).toBeInViewport();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

test('reads the text in an image without a network', async ({ app, window }) => {
  const folder = await mkdtemp(join(tmpdir(), 'documind-files-'));
  const canvas = drawText('Invoice number 48213', 900, 300);
  await writeFile(join(folder, 'invoice.png'), canvas.toBuffer('image/png'));

  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [join(folder, 'invoice.png')]);
  await window.getByRole('button', { name: 'Add files' }).click();
  const row = window.getByRole('row').filter({ hasText: 'invoice.png' });
  await expect(row).toContainText('Ready');
  await window.getByRole('button', { name: 'invoice.png', exact: true }).click();
  await expect(window.getByRole('complementary', { name: 'Document details' })).toContainText(
    'Certainty of recognised text',
  );
  await window
    .getByRole('complementary', { name: 'Document details' })
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(window.locator('svg text', { hasText: '48213' })).toBeInViewport();

  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('tab', { name: 'Documents' }).click();
  await expect(window.getByRole('checkbox', { name: 'English' })).toBeChecked();
  await writeFile(join(folder, 'deu.traineddata'), 'not a language');
  await choose(app, [join(folder, 'deu.traineddata')]);
  await window.getByRole('button', { name: 'Add language file' }).click();
  await expect(window.getByRole('alert')).toContainText('This is not a language file');
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
