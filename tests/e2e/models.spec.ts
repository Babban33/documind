import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGguf } from '../unit/node/gguf-builder';
import { choose, expect, launch, test } from './application';

test('shows this computer and keeps the limits for models', async ({ userData }) => {
  let app = await launch(userData);
  let window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('tab', { name: 'Models' }).click();
  // Windows checks the native libraries when they are loaded for the first time.
  await expect(window.getByText(/GB of .+ GB free/)).toBeVisible({ timeout: 45_000 });
  await window.getByLabel('Memory for models').selectOption('3 GB');
  await window.getByLabel('Run models on').selectOption('Processor');
  await window.getByLabel('Context size').selectOption('4096');
  await app.close();

  app = await launch(userData);
  window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('tab', { name: 'Models' }).click();
  await expect(window.getByLabel('Memory for models')).toHaveValue('3');
  await expect(window.getByLabel('Run models on')).toHaveValue('cpu');
  await expect(window.getByLabel('Context size')).toHaveValue('4096');
  await app.close();
});

test('adds, chooses and removes model files', async ({ userData }) => {
  const folder = await mkdtemp(join(tmpdir(), 'documind-files-'));
  const metadata = {
    'general.architecture': 'llama',
    'general.license': 'mit',
    'llama.context_length': 4096,
    'llama.embedding_length': 16,
    'llama.block_count': 1,
    'llama.attention.head_count': 1,
  };
  await writeFile(join(folder, 'first.gguf'), buildGguf({ metadata }));
  await writeFile(join(folder, 'second.gguf'), buildGguf({ metadata, weights: 96 }));
  await writeFile(join(folder, 'damaged.gguf'), buildGguf({ metadata }).subarray(0, 90));

  let app = await launch(userData);
  let window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('tab', { name: 'Models' }).click();
  await expect(window.getByText('None added.')).toHaveCount(3, { timeout: 45_000 });
  await choose(app, [folder]);
  await window.getByRole('button', { name: 'Add models' }).click();
  await window.getByRole('menuitem', { name: 'Use all models in a folder' }).click();
  await expect(window.getByText('Added first, second.')).toBeVisible();
  await expect(window.getByText('damaged: This is not a complete GGUF model file.')).toBeVisible();

  await window.getByRole('radio', { name: /^second/ }).click();
  await expect(window.getByRole('radio', { name: /^second/ })).toBeChecked();
  await window.getByRole('button', { name: 'Remove first' }).click();
  await window.getByRole('button', { name: 'Remove model' }).click();
  await expect(window.getByRole('radio')).toHaveCount(1);
  expect(existsSync(join(folder, 'first.gguf'))).toBe(true);
  await app.close();

  app = await launch(userData);
  window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  await window.getByRole('tab', { name: 'Models' }).click();
  await expect(window.getByRole('radio', { name: /^second/ })).toBeChecked();
  await app.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
