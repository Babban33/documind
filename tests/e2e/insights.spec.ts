import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { findProblems } from './accessibility';
import { choose, expect, test as base } from './application';

const clause =
  'The tenant keeps the flat clean and repairs small damage without delay, and the landlord repairs the roof, the walls and the heating.';
const lease = (name: string, rent: string, deposit: string) =>
  [
    `Lease of the flat. ${name} signed this lease as tenant.`,
    `Monthly rent: ${rent}`,
    `The deposit is ${deposit}.`,
    clause,
  ].join('\n\n');

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    const files = {
      'harbour.txt': lease('Maria Lopez', '900 euros', '1,800 euros'),
      'garden.txt': lease('Tom Reed', '1,200 euros', '2,400 euros'),
      'bread.txt': 'Mix flour, yeast and salt. Bake the bread in a hot oven for forty minutes.',
      'costs-2024.csv': 'Item,Costs\nEnergy,$100\nPaper,$20\n',
      'costs-2025.csv': 'Item,Costs\nEnergy,$130\nPaper,$25\n',
    };
    for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text);
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const button = (window: Page, name: string) => window.getByRole('button', { name, exact: true });

async function addFiles(app: ElectronApplication, window: Page, files: string) {
  await button(window, 'Library').click();
  await choose(app, [files]);
  await button(window, 'Add folder').click();
  await expect(window.getByRole('row').filter({ hasText: 'garden.txt' })).toContainText('Ready');
  await expect(window.getByRole('region', { name: 'Background work' })).toHaveCount(0);
}

async function compare(window: Page, names: string[]) {
  await button(window, 'Library').click();
  for (const name of names) await window.getByRole('checkbox', { name: `Select ${name}` }).check();
  await button(window, 'Compare').click();
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('Compare documents');
}

test('finds topics, values and shared text without a model', async ({ app, window, files }) => {
  await button(window, 'Explore').click();
  await expect(window.getByRole('heading', { name: 'Nothing to explore yet' })).toBeVisible();
  await addFiles(app, window, files);

  await button(window, 'Explore').click();
  const topic = window.getByRole('region').filter({ hasText: 'harbour.txt' });
  await expect(topic.getByRole('listitem')).toHaveCount(2);
  await expect(topic).toContainText('garden.txt');
  await expect(
    window.getByRole('region', { name: 'Not similar to other documents' }),
  ).toContainText('bread.txt');
  expect(await findProblems(window)).toEqual([]);

  await window.getByRole('tab', { name: 'Names and values' }).click();
  await window.getByLabel('Filter values').fill('900');
  const values = window.getByRole('list', { name: 'Names and values' });
  await values.getByRole('button', { name: /^Monthly rent: 900 euros/ }).click();
  await expect(values.locator('mark')).toHaveText('Monthly rent: 900 euros');
  expect(await findProblems(window)).toEqual([]);
  // Going back from the document shows the open value again.
  await values.getByRole('button', { name: /^harbour\.txt/ }).click();
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('harbour.txt');
  await button(window, 'Back').click();
  await expect(values.locator('mark')).toHaveText('Monthly rent: 900 euros');

  await window.getByRole('tab', { name: 'Shared text' }).click();
  await window.getByRole('button', { name: /^Show text that .* have in common$/ }).click();
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('Text in common');
  await expect(window.locator('mark')).toHaveCount(2);
  await expect(window.locator('mark').first()).toContainText('the landlord repairs the roof');
  expect(await findProblems(window)).toEqual([]);
});

test('compares values and tables without a model', async ({ app, window, files }) => {
  await addFiles(app, window, files);
  await button(window, 'harbour.txt').click();
  const details = window.getByRole('complementary', { name: 'Document details' });
  await expect(details.getByRole('region', { name: 'Related documents' })).toContainText(
    'garden.txt',
  );
  await details.getByRole('button', { name: 'Compare with garden.txt' }).click();
  const fields = window.getByRole('table', { name: 'Values' });
  await expect(fields.getByRole('row').filter({ hasText: 'Monthly rent' })).toContainText(
    '900 euros',
  );
  await expect(fields).toContainText('1,200 euros');
  await expect(window.getByRole('region', { name: 'What the documents say' })).toContainText(
    'Add one in the settings.',
  );
  await expect(window.getByRole('region', { name: 'Text in common' })).toBeVisible();
  expect(await findProblems(window)).toEqual([]);

  await compare(window, ['costs-2024.csv', 'costs-2025.csv']);
  const tables = window.getByRole('region', { name: 'Columns that their tables have in common' });
  await tables.getByRole('button', { name: 'Show data' }).click();
  await expect(tables.getByRole('row').filter({ hasText: 'Energy' })).toContainText('130');
  expect(await findProblems(window)).toEqual([]);
});

test.describe('with models', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('compares what documents say and finds names', async ({ app, window, files }) => {
    await addFiles(app, window, files);
    await compare(window, ['harbour.txt', 'garden.txt']);
    const result = window.getByRole('article', { name: 'Comparison' });
    await window.getByLabel('What to compare').fill('deposit, garage');
    await button(window, 'Compare').click();
    const row = (name: string) => result.getByRole('row').filter({ hasText: name });
    await expect(row('deposit').first()).toContainText('1,800 euros');
    await expect(row('deposit').first()).toContainText('2,400 euros');
    await expect(row('garage').getByText('Not found')).toHaveCount(2);
    expect(await findProblems(window)).toEqual([]);

    // The model chooses the aspects. One that no document mentions is left out.
    await window.getByLabel('What to compare').fill('');
    await button(window, 'Compare again').click();
    await expect(row('Deposit')).toHaveCount(1);
    await expect(row('garage')).toHaveCount(0);
    await expect(row('Weather')).toHaveCount(0);

    await button(window, 'Library').click();
    await button(window, 'harbour.txt').click();
    await button(window, 'Names and values').click();
    await button(window, 'Find names').click();
    const values = window.getByRole('list', { name: 'Names and values' });
    await expect(values).toContainText('Maria Lopez');
    await expect(button(window, 'Find names')).toHaveCount(0);
    await expect(values).not.toContainText('Invented Person');
    await window.getByLabel('Kind').selectOption({ label: 'People (1)' });
    await expect(values.getByRole('listitem')).toHaveCount(1);
  });
});
