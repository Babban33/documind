import BetterSqlite3 from 'better-sqlite3';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { choose, expect, launch, test as base } from './application';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    // Windows can give a short form of the path, which the application replaces with the full one.
    const parent = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    const folder = join(parent, 'Company');
    await mkdir(join(folder, 'Finance', '2025'), { recursive: true });
    await mkdir(join(folder, 'Letters'));
    await writeFile(join(folder, 'Finance', '2025', 'sales.csv'), 'month,total\nMay,10');
    await writeFile(join(folder, 'Finance', 'budget.txt'), 'The budget is 100.');
    await writeFile(join(folder, 'Letters', 'welcome.md'), '# Welcome');
    await writeFile(join(folder, 'Letters', 'broken.pdf'), '%PDF-1.7 nothing else');
    await use(folder);
    await rm(parent, { recursive: true, force: true, maxRetries: 5 });
  },
});

test('browses, filters, reprocesses and removes documents', async ({ app, window, files }) => {
  await window.getByRole('button', { name: 'Library' }).click();
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  const row = (name: string) => window.getByRole('row').filter({ hasText: name });
  await expect(row('sales.csv')).toContainText('Ready');
  await expect(row('broken.pdf')).toContainText('The file is damaged');

  // Browse to a nested folder.
  const folders = window.getByRole('tree', { name: 'Folders' });
  await expect(folders.getByRole('treeitem', { name: 'Company 4' })).toBeVisible();
  await folders.getByRole('treeitem', { name: 'Finance 2' }).focus();
  await window.keyboard.press('ArrowRight');
  await folders.getByRole('treeitem', { name: '2025 1' }).click();
  await expect(window.getByText('1 document', { exact: true })).toBeVisible();
  await expect(row('sales.csv')).toBeVisible();
  await folders.getByRole('treeitem', { name: 'All documents' }).click();
  await expect(window.getByText('4 documents')).toBeVisible();

  // Filter by name, type and status.
  await window.getByRole('searchbox', { name: 'Name' }).fill('BUDG');
  await expect(window.getByText('1 document', { exact: true })).toBeVisible();
  await expect(row('budget.txt')).toBeVisible();
  await window.getByRole('searchbox', { name: 'Name' }).fill('');
  await window.getByLabel('Type').selectOption('Markdown');
  await expect(row('welcome.md')).toBeVisible();
  await expect(row('budget.txt')).toBeHidden();
  await window.getByLabel('Type').selectOption('All types');
  await window.getByLabel('Status').selectOption('Failed');
  await expect(window.getByText('1 document', { exact: true })).toBeVisible();

  // The details explain what to do, and reprocessing reads the stored copy again.
  await window.getByRole('button', { name: 'broken.pdf', exact: true }).click();
  const details = window.getByRole('complementary', { name: 'Document details' });
  await expect(details).toContainText('The file is damaged and could not be read.');
  await expect(details).toContainText(join(files, 'Letters', 'broken.pdf'));
  await window.getByLabel('Status').selectOption('All statuses');
  await window.getByRole('checkbox', { name: 'Select all documents in the list' }).click();
  await expect(window.getByText('4 selected')).toBeVisible();
  // The actions can also be reached in the smallest window, next to the folders and the details.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(960, 640));
  for (const name of ['Compare', 'Process again', 'Remove']) {
    await window.getByRole('button', { name }).first().click({ trial: true });
  }
  await window.getByRole('button', { name: 'Process again' }).first().click();
  await expect(row('budget.txt')).toContainText('Ready');
  await expect(row('broken.pdf')).toContainText('The file is damaged');

  await details.getByRole('button', { name: 'Remove' }).click();
  await window.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(row('broken.pdf')).toBeHidden();
  await expect(details).toBeHidden();
  await expect(window.getByText('3 selected')).toBeVisible();

  await folders.getByRole('treeitem', { name: 'Finance 2' }).click();
  await window.getByRole('button', { name: 'Actions for folder Finance' }).click();
  await window.getByRole('menuitem', { name: 'Remove folder' }).click();
  await window.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(window.getByText('1 document', { exact: true })).toBeVisible();
  await expect(row('welcome.md')).toBeVisible();
});

test('scrolls smoothly through 10,000 documents', async ({ userData }) => {
  // The first start creates the database.
  const first = await launch(userData);
  const firstWindow = await first.firstWindow();
  await firstWindow.getByRole('button', { name: 'Library' }).click();
  await firstWindow.getByText('No documents yet').waitFor();
  await first.close();
  addDocuments(join(userData, 'library', 'library.db'), 10_000);

  const app = await launch(userData);
  const window = await app.firstWindow();
  await window.getByRole('button', { name: 'Library' }).click();
  await expect(window.getByText('10,000 documents')).toBeVisible();
  await expect(window.getByText('document-00000.txt')).toBeVisible();

  const { frames, slow } = await window.evaluate<{ frames: number; slow: number }>(`(async () => {
    const list = document.querySelector('[role="table"] [role="presentation"]').parentElement;
    const times = [];
    let previous = await new Promise(requestAnimationFrame);
    for (let step = 0; step < 120; step += 1) {
      list.scrollTop += 300;
      const now = await new Promise(requestAnimationFrame);
      times.push(now - previous);
      previous = now;
    }
    return { frames: times.length, slow: times.filter((time) => time > 100).length };
  })()`);
  expect(frames).toBe(120);
  expect(slow).toBeLessThan(6);

  await window.evaluate(`{
    const list = document.querySelector('[role="table"] [role="presentation"]').parentElement;
    list.scrollTop = list.scrollHeight;
  }`);
  await expect(window.getByText('document-09999.txt')).toBeVisible();
  // Only what is on screen may exist as elements.
  expect(await window.getByRole('row').count()).toBeLessThan(80);
  await app.close();
});

function addDocuments(file: string, count: number): void {
  const db = new BetterSqlite3(file);
  const insert = db.prepare(
    `INSERT INTO documents (name, source_path, type, status, source_size, source_modified_at,
       created_at, updated_at) VALUES (?, ?, 'txt', 'extracted', 10, 0, 0, 0)`,
  );
  db.transaction(() => {
    for (let index = 0; index < count; index += 1) {
      const name = `document-${String(index).padStart(5, '0')}.txt`;
      insert.run(name, `C:/files/${name}`);
    }
  })();
  db.close();
}
