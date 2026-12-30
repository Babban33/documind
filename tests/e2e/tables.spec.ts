import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { buildPdf } from '../unit/node/pdf-builder';
import { findProblems } from './accessibility';
import { choose, expect, test as base } from './application';

const row = (y: number, cells: string[]) =>
  cells.map((text, index) => ({ x: 50 + index * 180, y, text }));

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    await writeFile(
      join(folder, 'sales.csv'),
      'Month,Region,Revenue\nJan 2025,North,$100\nJan 2025,South,$50\nFeb 2025,North,$180\nTotal,,$330\n',
    );
    await writeFile(
      join(folder, 'staff.pdf'),
      buildPdf([
        {
          texts: [
            { x: 50, y: 720, text: 'Staff by site' },
            ...row(700, ['Site', 'People']),
            ...row(684, ['Harbour', '42']),
            ...row(668, ['Hill', '17']),
          ],
        },
      ]),
    );
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

const button = (window: Page, name: string) => window.getByRole('button', { name, exact: true });

test('calculates with tables and shows where each value comes from', async ({
  app,
  window,
  files,
}) => {
  await button(window, 'Analytics').click();
  await expect(window.getByRole('heading', { name: 'No data tables yet' })).toBeVisible();
  await button(window, 'Library').click();
  await choose(app, [files]);
  await button(window, 'Add folder').click();
  await button(window, 'Analytics').click();

  await button(window, 'sales.csv').click();
  const revenue = window.getByRole('table', { name: 'Numbers' }).getByRole('row').nth(1);
  await expect(revenue).toContainText('$330');
  await expect(revenue).toContainText('$110');
  await expect(window.getByText('One row with totals is left out')).toBeVisible();
  expect(await findProblems(window)).toEqual([]);

  await window.getByRole('tab', { name: 'Trend' }).click();
  await expect(window.getByText(/from \$150 to \$180 \(\+\$30, \+20%\)/)).toBeVisible();
  expect(await findProblems(window)).toEqual([]);

  await window.getByRole('tab', { name: 'Rows' }).click();
  await expect(window.getByRole('gridcell', { name: '$180' })).toBeVisible();
  expect(await findProblems(window)).toEqual([]);
  await window.getByRole('gridcell', { name: '$180' }).click();
  await expect(window.locator('[data-marked]')).toHaveText('$180');
});

test('asks the user to confirm a table from a PDF before it calculates', async ({
  app,
  window,
  files,
}) => {
  await button(window, 'Library').click();
  await choose(app, [join(files, 'staff.pdf')]);
  await button(window, 'Add files').click();
  await button(window, 'Analytics').click();
  await expect(window.getByText('Not checked yet')).toBeVisible();
  await button(window, 'Staff by site').click();
  await expect(window.getByRole('gridcell', { name: '42' })).toBeVisible();
  await expect(window.getByRole('tab')).toHaveCount(0);
  expect(await findProblems(window)).toEqual([]);

  await button(window, 'The table is right').click();
  await expect(window.getByRole('table', { name: 'Numbers' })).toContainText('59');
  await button(window, '42').click();
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('staff.pdf');
});

test('builds a chart without a model and explains what is not possible', async ({
  app,
  window,
  files,
}) => {
  await button(window, 'Library').click();
  await choose(app, [join(files, 'sales.csv')]);
  await button(window, 'Add files').click();
  await button(window, 'Analytics').click();
  await button(window, 'sales.csv').click();
  await window.getByRole('tab', { name: 'Chart' }).click();
  const chart = (title: string) => window.getByRole('img', { name: `Chart: ${title}.` });
  await expect(chart('Total Revenue by Month')).toBeVisible();
  await expect(window.getByLabel('Describe the chart')).toHaveCount(0);
  expect(await findProblems(window)).toEqual([]);

  await window.getByLabel('Type', { exact: true }).selectOption('Bars');
  await window.getByLabel('For each').selectOption('Region');
  await button(window, 'Add condition').click();
  const condition = window.getByRole('group', { name: 'Condition 1' });
  await condition.getByLabel('Column').selectOption('Month');
  await condition.getByLabel('Value').fill('Jan 2025');
  await condition.getByLabel('Value').press('Enter');
  await expect(chart('Total Revenue by Region, where Month is Jan 2025')).toBeVisible();
  await button(window, 'Show data').click();
  const data = window.getByRole('table', { name: 'Total Revenue by Region' });
  await expect(data.getByRole('row')).toHaveText([/Region/, /North.*100/, /South.*50/]);
  expect(await findProblems(window)).toEqual([]);

  await condition.getByLabel('Value').fill('May 1999');
  await condition.getByLabel('Value').press('Enter');
  await expect(window.getByRole('alert')).toContainText('No row of the table matches');
  await button(window, 'Remove condition').click();
  await window.getByLabel('Type', { exact: true }).selectOption('Pie');
  await window.getByLabel('Calculation').selectOption('Average');
  await expect(window.getByRole('alert')).toContainText('the parts of one total');
  await window.getByLabel('Calculation').selectOption('Total');

  await window.getByRole('button', { name: /^sales\.csv/ }).click();
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('sales.csv');
  await expect(window.getByRole('grid')).toBeVisible();
});

test.describe('with a language model', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('draws charts from a description and in the chat', async ({ app, window, files }) => {
    await button(window, 'Library').click();
    await choose(app, [join(files, 'sales.csv')]);
    await button(window, 'Add files').click();
    await button(window, 'Analytics').click();
    await button(window, 'sales.csv').click();
    await window.getByRole('tab', { name: 'Chart' }).click();
    await window.getByLabel('Describe the chart').fill('Revenue of the regions as a pie');
    await button(window, 'Draw').click();
    await expect(window.getByLabel('Type', { exact: true })).toHaveValue('pie');
    await expect(window.getByRole('img', { name: 'Total Revenue by Region' })).toBeVisible();

    await button(window, 'Chat').click();
    await window.getByLabel('Question').fill('Show a chart of the revenue for each region');
    await window.keyboard.press('Enter');
    const answer = window.getByRole('article', { name: 'Answer' });
    await expect(answer).toContainText('The highest value is $280 for North');
    await expect(answer.getByRole('img', { name: 'Total Revenue by Region' })).toBeVisible();
    expect(await findProblems(window)).toEqual([]);
    await answer.getByRole('button', { name: 'Show data' }).click();
    await expect(answer.getByRole('row')).toHaveText([/Region/, /North.*280/, /South.*50/]);
    await answer
      .getByRole('button', { name: /^Source 1: sales.csv/ })
      .first()
      .click();
    await expect(window.getByRole('grid')).toBeVisible();
  });
});
