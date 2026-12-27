import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { choose, expect, launch, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await writeFile(join(folder, 'rent.txt'), 'The monthly rent is 900 euros.');
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});
test.use({ models: ['embedding', 'llm'] });

const row = (window: Page, name: string) => window.getByRole('row').filter({ hasText: name });
const openLibrary = (window: Page) =>
  window.getByRole('button', { name: 'Library', exact: true }).click();

test('follows changes on request, by watching and at the next start', async ({
  app,
  window,
  files,
  userData,
}) => {
  await openLibrary(window);
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  await expect(row(window, 'rent.txt')).toContainText('Ready');

  await window.getByRole('button', { name: 'Chat' }).click();
  await window.getByLabel('Question').fill('What is the monthly rent?');
  await window.keyboard.press('Enter');
  await window.getByRole('button', { name: 'Show 1 source' }).click();
  const sources = window.getByRole('region', { name: 'Sources' });
  await expect(sources.locator('mark')).toHaveText('The monthly rent is 900 euros.');
  await expect(sources).not.toContainText('has changed');

  const chooseAction = async (name: string) => {
    await openLibrary(window);
    await window.getByRole('treeitem').nth(1).click();
    await window.getByRole('button', { name: /^Actions for folder/ }).click();
    await window.getByRole('menuitem', { name }).click();
  };
  await writeFile(join(files, 'rent.txt'), 'The monthly rent is now 950 euros.');
  await writeFile(join(files, 'added.txt'), 'Another document');
  await chooseAction('Look for changes now');
  await expect(row(window, 'added.txt')).toContainText('Ready');

  // The old answer keeps its source, and says that the document has changed.
  await window.getByRole('button', { name: 'Chat' }).click();
  await window.getByRole('button', { name: 'What is the monthly rent?', exact: true }).click();
  await window.getByRole('button', { name: 'Show 1 source' }).click();
  await expect(sources).toContainText('version 1. The document has changed since then.');
  await expect(sources.locator('mark')).toHaveText('The monthly rent is 900 euros.');

  await chooseAction('Watch for changes');
  await expect(window.getByText('Watched for changes')).toBeVisible();
  await writeFile(join(files, 'watched.txt'), 'Noticed without asking');
  await expect(row(window, 'watched.txt')).toContainText('Ready', { timeout: 15_000 });

  await app.close();
  await rm(join(files, 'added.txt'));
  const again = await launch(userData, true);
  const restarted = await again.firstWindow();
  await openLibrary(restarted);
  await restarted.getByLabel('Status').selectOption('Original file missing');
  await expect(row(restarted, 'added.txt')).toBeVisible();
  await expect(row(restarted, 'rent.txt')).toHaveCount(0);
  await restarted.getByRole('button', { name: 'added.txt', exact: true }).click();
  await expect(restarted.getByRole('complementary', { name: 'Document details' })).toContainText(
    'no longer in its folder',
  );
  await again.close();
});
