import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { findProblems } from './accessibility';
import { choose, expect, launch, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await writeFile(join(folder, 'rent.txt'), 'The monthly rent is 900 euros.');
    await writeFile(join(folder, 'broken.pdf'), 'This is not a PDF file.');
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const button = (window: Page, name: string) => window.getByRole('button', { name, exact: true });

test('the first page shows what is in the library', async ({ app, window, files }) => {
  await expect(window.getByRole('heading', { name: 'Start with your documents' })).toBeVisible();
  await button(window, 'Add a language model').click();
  await expect(window.getByRole('tab', { name: 'Models' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await button(window, 'Home').click();
  await choose(app, [files]);
  await button(window, 'Add folder').click();

  const library = window.getByRole('region', { name: 'Library' });
  await expect(library.getByRole('heading')).toHaveText('1 document in 1 folder');
  await expect(library.getByRole('button', { name: '1 ready' })).toBeVisible();
  await expect(window.getByText('1 file was not added.')).toBeVisible();
  const activity = window.getByRole('region', { name: 'Recent activity' });
  await expect(activity.getByRole('button', { name: /^Added rent\.txt/ })).toBeVisible();
  expect(await findProblems(window)).toEqual([]);

  await library.getByRole('button', { name: '1 ready' }).click();
  await expect(window.getByLabel('Status')).toHaveValue('ready');
  await expect(window.getByRole('row').filter({ hasText: 'rent.txt' })).toBeVisible();

  // Without a model, the field on the first page searches.
  await button(window, 'Home').click();
  await window.getByLabel('Search in documents').fill('monthly rent');
  await window.keyboard.press('Enter');
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('Search');
  await expect(window.getByRole('main')).toContainText('The monthly rent is 900 euros.');
});

test.describe('with models', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('asks from the first page and deletes all conversations', async ({ app, window, files }) => {
    await choose(app, [files]);
    await button(window, 'Add folder').click();
    await expect(button(window, '1 ready')).toBeVisible();
    await window.getByLabel('Question').fill('What is the monthly rent?');
    await window.keyboard.press('Enter');
    await expect(window.getByRole('log')).toContainText('The monthly rent is 900 euros.');
    await button(window, 'Home').click();
    const conversations = window.getByRole('region', { name: 'Conversations' });
    await conversations.getByRole('button', { name: /^What is the monthly rent\?/ }).click();
    await expect(window.getByRole('log')).toContainText('The monthly rent is 900 euros.');

    await button(window, 'Settings').click();
    await window.getByRole('tab', { name: 'Privacy' }).click();
    await button(window, 'Delete all conversations').click();
    await button(window, 'Delete').click();
    await expect(window.getByText('All conversations were deleted.')).toBeVisible();
    await button(window, 'Home').click();
    await expect(conversations).toContainText('No conversations yet.');
  });
});

test('settings stay after a restart', async ({ userData, files }) => {
  let app = await launch(userData);
  let window = await app.firstWindow();
  const openTab = async (name: string) => {
    await button(window, 'Settings').click();
    await window.getByRole('tab', { name }).click();
  };
  const zoom = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.zoomFactor);
  await openTab('General');
  await window.getByLabel('Theme').selectOption('Dark');
  await window.getByLabel('Size of text and buttons').selectOption('Large');
  await expect.poll(zoom).toBeCloseTo(1.15);
  await openTab('Models');
  await window.getByLabel('Wording of answers').selectOption('Precise', { timeout: 45_000 });
  await openTab('Documents');
  await window.getByLabel('Documents read at the same time').selectOption('1');
  await window.getByLabel('Watch new folders for changes').click();
  await expect(window.getByLabel('Watch new folders for changes')).toBeChecked();
  expect(await findProblems(window)).toEqual([]);

  await window.evaluate(
    `documind.request('search.run', { query: 'rent', filter: {}, limit: 1, mode: 'keyword' })`,
  );
  const history = () => window.evaluate(`documind.request('search.history', {})`);
  expect(await history()).toEqual({ ok: true, value: ['rent'] });
  await openTab('Privacy');
  await window.getByLabel('Remember searches').click();
  await expect.poll(history).toEqual({ ok: true, value: [] });
  await button(window, 'Test now').click();
  await expect(window.getByText('connection refused')).toHaveCount(4);
  expect(await findProblems(window)).toEqual([]);
  await app.close();

  app = await launch(userData);
  window = await app.firstWindow();
  await openTab('General');
  await expect(window.getByLabel('Theme')).toHaveValue('dark');
  await expect(window.getByLabel('Size of text and buttons')).toHaveValue('115');
  await expect.poll(zoom).toBeCloseTo(1.15);
  await openTab('Models');
  await expect(window.getByLabel('Wording of answers')).toHaveValue('0', { timeout: 45_000 });
  await openTab('Documents');
  await expect(window.getByLabel('Documents read at the same time')).toHaveValue('1');
  await openTab('Privacy');
  await expect(window.getByLabel('Remember searches')).not.toBeChecked();

  // The setting for new folders is used.
  await button(window, 'Library').click();
  await choose(app, [files]);
  await button(window, 'Add folder').click();
  await window.getByRole('treeitem').nth(1).click();
  await expect(window.getByText('Watched for changes')).toBeVisible();

  await openTab('Storage');
  const storage = window.getByRole('table', { name: 'Storage' });
  await expect(
    storage.getByRole('row', { name: /^Copies of your documents 1 30 bytes/ }),
  ).toBeVisible();
  await expect(button(window, 'Delete earlier versions')).toBeDisabled();
  expect(await findProblems(window)).toEqual([]);
  await app.close();
});
