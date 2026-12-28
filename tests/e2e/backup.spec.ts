import { appendFile, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { findProblems } from './accessibility';
import { choose, expect, launch, test as base } from './application';

/** A folder with documents, and another one for backups. */
const test = base.extend<{ files: string; drive: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await writeFile(join(folder, 'rent.txt'), 'The monthly rent is 900 euros.');
    await writeFile(join(folder, 'pets.txt'), 'Dogs are allowed in the garden.');
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  drive: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-drive-')));
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const button = (window: Page, name: string) => window.getByRole('button', { name, exact: true });

async function openStorage(window: Page) {
  await button(window, 'Settings').click();
  await window.getByRole('tab', { name: 'Storage' }).click();
}

async function addFolder(app: ElectronApplication, window: Page, folder: string, ready: string) {
  await button(window, 'Home').click();
  await choose(app, [folder]);
  await button(window, 'Add folder').click();
  await expect(button(window, ready)).toBeVisible();
}

async function backUp(app: ElectronApplication, window: Page, drive: string) {
  await openStorage(window);
  await choose(app, [drive]);
  await button(window, 'Back up now').click();
  await expect(window.getByText(/^Last backup: /)).toBeVisible();
  const [name = ''] = await readdir(drive);
  return join(drive, name);
}

test.describe('with models', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('restores documents, search, conversations and citations', async ({
    app,
    window,
    files,
    drive,
  }) => {
    await addFolder(app, window, files, '2 ready');
    await window.getByLabel('Question').fill('What is the monthly rent?');
    await window.keyboard.press('Enter');
    await expect(window.getByRole('log')).toContainText('The monthly rent is 900 euros.');
    const backup = await backUp(app, window, drive);
    expect(await findProblems(window)).toEqual([]);

    // Everything that the backup has is deleted.
    await window.evaluate(`documind.request('chat.removeAll', {})`);
    await window.evaluate(`documind.request('documents.remove', { documentIds: [1, 2] })`);
    await button(window, 'Home').click();
    await expect(window.getByRole('region', { name: 'Conversations' })).toContainText(
      'No conversations yet.',
    );

    // A damaged copy changes nothing.
    await openStorage(window);
    const damaged = join(drive, 'damaged');
    await mkdir(damaged);
    await choose(app, [damaged]);
    await button(window, 'Restore a backup').click();
    await expect(window.getByRole('alert')).toContainText('This folder is not a DocuMind backup.');

    await choose(app, [backup]);
    await button(window, 'Restore a backup').click();
    const question = window.getByRole('dialog', { name: 'Restore this backup?' });
    await expect(question).toContainText('contains 2 documents');
    expect(await findProblems(window)).toEqual([]);
    await question.getByRole('button', { name: 'Restore' }).click();

    // The window starts again with the restored library.
    await expect(button(window, '2 ready')).toBeVisible();
    await window.getByRole('button', { name: /^What is the monthly rent\?/ }).click();
    const log = window.getByRole('log');
    await expect(log).toContainText('The monthly rent is 900 euros.');
    await log
      .getByRole('button', { name: /^Source 1/ })
      .first()
      .click();
    await expect(window.getByRole('heading', { level: 1 })).toHaveText('rent.txt');
    await expect(window.locator('mark').first()).toHaveText('The monthly rent is 900 euros.');
    await button(window, 'Search').click();
    await window.getByLabel('Search in documents').fill('dogs garden');
    await window.keyboard.press('Enter');
    await expect(window.getByRole('main')).toContainText('Dogs are allowed in the garden.');
    // The models stay, so new questions are answered.
    await button(window, 'Home').click();
    await window.getByLabel('Question').fill('Are dogs allowed?');
    await window.keyboard.press('Enter');
    await expect(window.getByRole('log')).toContainText('Dogs are allowed in the garden.');

    // The replaced library had no documents.
    await openStorage(window);
    await button(window, 'Go back to it').click();
    await button(window, 'Go back').click();
    await expect(window.getByRole('heading', { name: '0 documents in 1 folder' })).toBeVisible();
    await openStorage(window);
    await button(window, 'Delete it').click();
    await button(window, 'Delete').click();
    await expect(button(window, 'Go back to it')).toHaveCount(0);
  });
});

test('a damaged backup leaves the library as it is', async ({ app, window, files, drive }) => {
  await addFolder(app, window, files, '2 ready');
  const backup = await backUp(app, window, drive);
  await writeFile(join(files, 'later.txt'), 'This was added after the backup.');
  await addFolder(app, window, files, '3 ready');

  await appendFile(join(backup, 'library.db'), 'x');
  await openStorage(window);
  await choose(app, [backup]);
  await button(window, 'Restore a backup').click();
  await button(window, 'Restore').click();
  await expect(window.getByRole('alert')).toContainText('Your library was not changed.');
  await button(window, 'Home').click();
  await expect(button(window, '3 ready')).toBeVisible();
});

test('offers a backup if the library cannot be opened', async ({ userData, files, drive }) => {
  let app = await launch(userData);
  let window = await app.firstWindow();
  await addFolder(app, window, files, '2 ready');
  const backup = await backUp(app, window, drive);
  await app.close();
  await rm(join(userData, 'library', 'library.db-wal'), { force: true });
  await writeFile(join(userData, 'library', 'library.db'), 'This is not a database.');

  app = await launch(userData);
  await choose(app, [backup]);
  // The user wants to restore the backup, and confirms it.
  const asked = await app.evaluate(({ dialog }) => {
    const messages: string[] = [];
    dialog.showMessageBox = ((_window: unknown, { message }: { message: string }) => {
      messages.push(message);
      return Promise.resolve({ response: 1, checkboxChecked: false });
    }) as never;
    Object.assign(globalThis, { messages });
    return messages;
  });
  expect(asked).toEqual([]);
  window = await app.firstWindow();
  await expect(button(window, '2 ready')).toBeVisible({ timeout: 45_000 });
  expect(
    await app.evaluate(() => (globalThis as never as { messages: string[] }).messages),
  ).toEqual(['DocuMind cannot open your library', 'Restore this backup?']);
  await app.close();
});
