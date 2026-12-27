import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { choose, expect, test } from './application';

test('reads the text in an image without a network', async ({ app, window }) => {
  const folder = await mkdtemp(join(tmpdir(), 'documind-files-'));
  const canvas = createCanvas(900, 300);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 900, 300);
  context.fillStyle = 'black';
  context.font = '40px sans-serif';
  context.fillText('Invoice number 48213', 60, 120);
  await writeFile(join(folder, 'invoice.png'), canvas.toBuffer('image/png'));

  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [join(folder, 'invoice.png')]);
  await window.getByRole('button', { name: 'Add files' }).click();
  const row = window.getByRole('row').filter({ hasText: 'invoice.png' });
  await expect(row).toContainText('Text read');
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
  await expect(window.getByRole('checkbox', { name: 'English' })).toBeChecked();
  await writeFile(join(folder, 'deu.traineddata'), 'not a language');
  await choose(app, [join(folder, 'deu.traineddata')]);
  await window.getByRole('button', { name: 'Add language file' }).click();
  await expect(window.getByRole('alert')).toContainText('This is not a language file');
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
