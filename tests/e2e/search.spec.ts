import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { choose, expect, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await mkdir(join(folder, 'Finance'));
    await writeFile(join(folder, 'garden.txt'), 'The roses need water every morning.');
    await writeFile(
      join(folder, 'Finance', 'budget.md'),
      '# Marketing\n\nThe marketing budget for 2024 is 250,000 euros.\n\n# Travel\n\nTrips need an approval.',
    );
    await writeFile(
      join(folder, 'Finance', 'costs.csv'),
      'Item,Cost\nMarketing,1200\nTravel,300\n',
    );
    const old = new Date('2020-05-01T12:00:00');
    await utimes(join(folder, 'garden.txt'), old, old);
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const results = (window: Page) =>
  window.getByRole('list', { name: 'Results' }).getByRole('listitem');

async function search(window: Page, query: string) {
  await window.getByRole('searchbox', { name: 'Search in documents' }).fill(query);
  await window.getByRole('button', { name: 'Search', exact: true }).last().click();
}

async function addAndOpenSearch(
  app: Parameters<typeof choose>[0],
  window: Page,
  files: string,
): Promise<void> {
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  for (const name of ['garden.txt', 'budget.md', 'costs.csv']) {
    await expect(window.getByRole('row').filter({ hasText: name })).toContainText('Ready');
  }
  await window.getByRole('navigation').getByRole('button', { name: 'Search' }).click();
}

test('finds words without a model, filters and opens the source', async ({
  app,
  window,
  files,
}) => {
  await addAndOpenSearch(app, window, files);
  await search(window, 'What is the marketing budget?');
  await expect(results(window)).toHaveCount(2);
  await expect(results(window).first()).toContainText('budget.md');
  await expect(results(window).first().locator('mark')).toHaveText([
    'Marketing',
    'marketing',
    'budget',
  ]);
  await expect(window.getByText('DocuMind needs an embedding model')).toBeVisible();

  await window.getByLabel('Type').selectOption('csv');
  await expect(results(window)).toHaveCount(1);
  await expect(results(window)).toContainText('costs.csv');
  await window.getByLabel('Type').selectOption('');
  await search(window, 'water OR marketing');
  await expect(results(window)).toHaveCount(3);
  await window.getByLabel('to', { exact: true }).fill('2020-05-01');
  await expect(results(window)).toHaveCount(1);
  await expect(results(window)).toContainText('garden.txt');
  await window.getByLabel('to', { exact: true }).fill('');
  await window.getByLabel('Folder').selectOption({ index: 2 });
  await expect(results(window)).toHaveCount(2);

  await results(window).getByRole('button', { name: 'budget.md' }).click();
  await expect(window.getByRole('heading', { level: 1, name: 'budget.md' })).toBeVisible();
  await expect(window.locator('mark').first()).toBeInViewport();
  await expect(window.locator('mark').filter({ hasText: '250,000 euros' })).toBeInViewport();
  await window.getByRole('button', { name: 'Back' }).click();
  await expect(results(window)).toHaveCount(2);

  await search(window, 'zebra');
  await expect(window.getByText('No passages found')).toBeVisible();
  await search(window, '');
  await window.getByRole('button', { name: 'water OR marketing' }).click();
  await expect(results(window)).toHaveCount(2);
  await search(window, '');
  await window.getByRole('button', { name: 'Clear' }).click();
  await expect(window.getByText('Search inside your documents')).toBeVisible();
});

test.describe('with an embedding model', () => {
  test.use({ models: ['embedding'] });

  test('finds passages by meaning as well', async ({ app, window, files }) => {
    await addAndOpenSearch(app, window, files);
    // Every passage has a meaning, but only one contains the word.
    await search(window, 'roses');
    await expect(results(window)).toHaveCount(4);
    await expect(results(window).first()).toContainText('garden.txt');
    await expect(window.getByText('embedding model')).toBeHidden();
    await window.getByLabel('Search by').selectOption('Words only');
    await expect(results(window)).toHaveCount(1);
    await window.getByLabel('Search by').selectOption('Meaning only');
    await expect(results(window)).toHaveCount(4);
    await search(window, '"roses need"');
    await window.getByLabel('Search by').selectOption('Words and meaning');
    await expect(results(window)).toHaveCount(1);
  });
});
