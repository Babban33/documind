import { expect, test } from 'vitest';
import { compareTables } from '../../../src/core/analysis/table-comparison';
import { TableQuestions } from '../../../src/core/answering/table-questions';
import { setUpSearch } from './search-set-up';
import { numberColumn, setUpTables, textColumn } from './table-set-up';

function setUp() {
  const set = setUpTables(setUpSearch());
  const questions = new TableQuestions({
    tables: set.tables,
    runtime: { generate: () => Promise.reject(new Error('No model is needed')) },
  });
  const documentOf = (tableId: number) => set.tables.get(tableId).documentId;
  const addYear = (year: number, revenues: [string, number][], column = 'Revenue') =>
    documentOf(
      set.addTable(
        [textColumn('Region'), numberColumn(column, '€'), numberColumn('Share', '%')],
        [...revenues.map(([region, value]) => [region, value, 50]), ['Total', 9999, 100]],
        { documentName: `sales-${year}.xlsx` },
      ),
    );
  return { ...set, questions, documentOf, addYear };
}

test('compares a column that tables of several documents have in common', async () => {
  const { tables, addYear } = setUp();
  const first = addYear(2023, [
    ['North', 100],
    ['South', 50.1],
  ]);
  const second = addYear(
    2024,
    [
      ['North', 120],
      ['South', 80.2],
      ['West', 10],
    ],
    'REVENUE (€)',
  );
  const compared = await compareTables(tables, [first, second]);
  expect(compared).toMatchObject([
    {
      name: 'Revenue',
      calculation: 'sum',
      unit: '€',
      // The rows with totals are not counted twice.
      values: [
        { value: 150.1, rowCount: 2 },
        { value: 210.2, rowCount: 3 },
      ],
      chart: {
        title: 'Total Revenue by Region',
        data: {
          kind: 'bar',
          labels: ['North', 'South', 'West'],
          series: [
            { name: 'sales-2023.xlsx', values: [100, 50.1, null] },
            { name: 'sales-2024.xlsx', values: [120, 80.2, 10] },
          ],
        },
      },
    },
    { name: 'Share', calculation: 'average' },
  ]);
});

test('compares totals if the rows have different names', async () => {
  const { tables, addYear } = setUp();
  const ids = [addYear(2023, [['North', 1]]), addYear(2024, [['Sofia', 2]])];
  const [revenue] = await compareTables(tables, ids);
  expect(revenue?.chart).toMatchObject({
    title: 'Total Revenue by document',
    data: { labels: ['sales-2023.xlsx', 'sales-2024.xlsx'], series: [{ values: [1, 2] }] },
  });
});

test('leaves out what cannot be compared', async () => {
  const { tables, addTable, documentOf } = setUp();
  const add = (columns: Parameters<typeof addTable>[0], options = {}) =>
    documentOf(addTable(columns, [[1]], options));
  const euros = add([numberColumn('Price', '€')]);
  expect(await compareTables(tables, [euros, add([numberColumn('Price', '$')])])).toEqual([]);
  expect(await compareTables(tables, [euros, add([textColumn('Price')])])).toEqual([]);
  expect(
    await compareTables(tables, [euros, add([numberColumn('Price', '€')], { confirmed: false })]),
  ).toEqual([]);
  expect(await compareTables(tables, [euros])).toEqual([]);
});

test('answers a comparison of files with calculated values', async () => {
  const { questions, addYear } = setUp();
  const first = addYear(2023, [['North', 150]]);
  const second = addYear(2024, [['North', 200.5]]);
  const answer = await questions.compare(
    'Compare the revenue figures in these Excel files',
    undefined,
    [],
  );
  expect(answer?.text).toBe(
    [
      '**Total Revenue of each document**',
      '- sales-2024.xlsx: **€200.5**, from 1 row [[1]]\n- sales-2023.xlsx: **€150**, from 1 row [[2]]',
      'sales-2024.xlsx has €50.5 (+33.7%) more than sales-2023.xlsx.',
    ].join('\n\n'),
  );
  expect(answer?.cited.map(({ documentId, tag }) => [documentId, tag])).toEqual([
    [second, 1],
    [first, 2],
  ]);
  expect(answer?.attachments).toHaveLength(2);
  expect(
    await questions.compare('Compare the revenue of 2023 and 2024', undefined, []),
  ).toBeDefined();
});

test('leaves a comparison to the text if the tables do not explain it', async () => {
  const { questions, addYear } = setUp();
  const first = addYear(2023, [['North', 150]]);
  addYear(2024, [['North', 200]]);
  const compare = (question: string, documentIds?: number[]) =>
    questions.compare(question, documentIds, []);
  expect(await compare('Compare the revenue and the warranty terms')).toBeUndefined();
  expect(await compare('Compare the two contracts')).toBeUndefined();
  expect(await compare('Compare the revenue', [first])).toBeUndefined();
});
