import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { findProblems } from './accessibility';
import { choose, expect, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await writeFile(join(folder, 'rent.txt'), 'The monthly rent is 900 euros.');
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const button = (window: Page, name: string) => window.getByRole('button', { name, exact: true });
const openDetails = async (window: Page) => {
  await button(window, 'Library').click();
  await expect(window.getByRole('row').filter({ hasText: 'rent.txt' })).toContainText('Ready');
  await button(window, 'rent.txt').click();
  await window
    .getByRole('complementary', { name: 'Document details' })
    .getByRole('button', { name: 'Summary' })
    .click();
};

test('explains that summaries need a model', async ({ app, window, files }) => {
  await button(window, 'Library').click();
  await choose(app, [join(files, 'rent.txt')]);
  await button(window, 'Add files').click();
  await openDetails(window);
  await expect(window.getByRole('heading', { name: 'Add a language model first' })).toBeVisible();
});

test.describe('with models', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('summarises a document, its changes and the library', async ({ app, window, files }) => {
    await button(window, 'Library').click();
    await choose(app, [files]);
    await button(window, 'Add folder').click();
    await openDetails(window);
    await expect(window.getByRole('heading', { level: 1 })).toHaveText('Summary of rent.txt');
    await button(window, 'Write summary').click();
    const summary = window.getByRole('article', { name: 'Summary' });
    await expect(summary).toContainText('The monthly rent is 900 euros.');
    await expect(summary).toContainText('is based on version 1');
    await button(window, 'Show 1 source').click();
    await expect(summary.locator('mark')).toHaveText('The monthly rent is 900 euros.');
    expect(await findProblems(window)).toEqual([]);

    await writeFile(join(files, 'rent.txt'), 'The monthly rent is 950 euros.');
    await button(window, 'Library').click();
    await window.getByRole('treeitem').nth(1).click();
    await window.getByRole('button', { name: /^Actions for folder/ }).click();
    await window.getByRole('menuitem', { name: 'Look for changes now' }).click();
    await expect(window.getByText('Looking for documents')).toHaveCount(0);
    await openDetails(window);
    await expect(summary).toContainText('This summary is outdated.');

    await window.getByRole('tab', { name: 'Latest changes' }).click();
    await button(window, 'Write summary').click();
    await expect(summary).toContainText('compares version 1 with version 2');
    await button(window, 'Show 2 sources').click();
    await expect(summary.locator('mark')).toHaveText([
      'The monthly rent is 900 euros.',
      'The monthly rent is 950 euros.',
    ]);
    // Going back from a source returns to the same kind of summary.
    await summary
      .getByRole('button', { name: /^rent\.txt/ })
      .last()
      .click();
    await expect(window.getByRole('heading', { level: 1 })).toHaveText('rent.txt');
    await button(window, 'Back').click();
    await expect(window.getByRole('tab', { name: 'Latest changes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await button(window, 'Library').click();
    await window.getByRole('main').getByRole('button', { name: 'Summary' }).click();
    await button(window, 'Write summary').click();
    await expect(summary).toContainText('is based on 1 document.');
  });
});
