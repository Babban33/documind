import { expect, test } from 'vitest';
import {
  type Choice,
  completeChoice,
  findGroupings,
  findNamedPeriod,
  findNamedValues,
} from '../../../src/core/answering/question-terms';
import type { ChartRequest } from '../../../src/shared/domain/chart-request';
import type { CellValue, TableColumn } from '../../../src/shared/domain/documents';
import type { TableRow } from '../../../src/shared/domain/tables';
import { numberColumn, textColumn } from './table-set-up';

const toRows = (cells: CellValue[][]): TableRow[] =>
  cells.map((row, position) => ({ position, sourceRow: null, excerpt: null, cells: row }));

const orders = {
  name: 'Orders',
  columns: [
    { name: 'Date', type: 'date' },
    textColumn('City'),
    textColumn('Product'),
    numberColumn('Quantity'),
    numberColumn('Amount (net)', '€'),
  ] as TableColumn[],
};
const orderRows = toRows([
  ['2025-01-14', 'York', 'Desk', 4, 1600],
  ['2025-02-20', 'New York', 'Lamp', 10, 350],
  ['2025-02-21', 'Oslo', 'Order', 1, 5],
]);
const staff = {
  name: 'Staff',
  columns: [textColumn('Site'), numberColumn('2024'), numberColumn('2025')],
};
const staffRows = toRows([
  ['Harbour', 1, 2],
  ['Hill', 3, 4],
]);

const model: ChartRequest = {
  kind: 'bar',
  labels: null,
  period: null,
  values: [4],
  split: null,
  calculation: 'sum',
  filters: [],
};

const complete = (
  question: string,
  chart: Choice['chart'],
  request: Partial<ChartRequest> = {},
  table = orders,
  rows = orderRows,
) => completeChoice(question, table, rows, { chart, request: { ...model, ...request } });

test('finds the values that a question names', () => {
  const find = (question: string) => [...findNamedValues(question, orders, orderRows)];
  expect(find('How many desks went to york?')).toEqual([
    [1, ['York']],
    [2, ['Desk']],
  ]);
  expect(find('And to New York?')).toEqual([[1, ['New York']]]);
  expect(find('Compare Oslo and York')).toEqual([[1, ['York', 'Oslo']]]);
  // "Order" is a product, but also what the table is about. "Desktop" is another word.
  expect(find('All orders of desktop computers')).toEqual([]);
});

test('finds a period, but leaves ranges to the model', () => {
  expect(findNamedPeriod('What did we sell in March 2025?')).toBe('March 2025');
  expect(findNamedPeriod('The sales in 2025')).toBe('2025');
  expect(findNamedPeriod('Sales of Q1 2025, please')).toBe('Q1 2025');
  expect(findNamedPeriod('Sales since 2024')).toBeUndefined();
  expect(findNamedPeriod('Sales in 2024 and 2025')).toBeUndefined();
  expect(findNamedPeriod('The 5000 chairs')).toBeUndefined();
});

test('finds what is shown separately', () => {
  const find = (question: string) => findGroupings(question, orders, 0);
  expect(find('Amount per month for each product')).toEqual({ columns: [0, 2], length: 'month' });
  expect(find('Quarterly amounts by city')).toEqual({ columns: [0, 1], length: 'quarter' });
  expect(find('The product with the highest amount')).toEqual({ columns: [], length: null });
});

test('adds conditions that the model left out, and removes those that only repeat them', () => {
  const wrong = [
    { column: 1, operator: 'contains' as const, value: 'February' },
    { column: 4, operator: 'contains' as const, value: '2025' },
  ];
  expect(
    complete('What is the amount of the lamps in February 2025?', 'number', {
      labels: 2,
      filters: wrong,
    }),
  ).toEqual({
    chart: 'number',
    request: {
      ...model,
      filters: [
        { column: 0, operator: 'is', value: 'February 2025' },
        { column: 2, operator: 'is', value: 'Lamp' },
      ],
    },
  });
  // The same name in the wrong column would match no row.
  const elsewhere = { column: 2, operator: 'contains' as const, value: 'York' };
  expect(complete('Amount in York', 'number', { filters: [elsewhere] })?.request.filters).toEqual([
    { column: 1, operator: 'is', value: 'York' },
  ]);
  const limit = { column: 4, operator: 'atLeast' as const, value: '100' };
  expect(complete('Amount above 100?', 'number', { filters: [limit] })?.request.filters).toEqual([
    limit,
  ]);
});

test('uses the column that the question means', () => {
  // A number of rows has no average.
  const rowsOnly = { values: [], calculation: 'average' as const };
  expect(complete('What is the average quantity?', 'number', rowsOnly)?.request.values).toEqual([
    3,
  ]);
  expect(complete('What is the average?', 'number', rowsOnly)).toBeUndefined();
  expect(
    complete('How many lamps were sold?', 'number', { values: [3], calculation: 'count' })?.request,
  ).toMatchObject({ calculation: 'sum', filters: [{ column: 2, value: 'Lamp' }] });
  expect(
    complete('Staff of the harbour in 2025', 'number', { values: [1] }, staff, staffRows),
  ).toMatchObject({
    chart: 'number',
    request: { values: [2], filters: [{ column: 0, operator: 'is', value: 'Harbour' }] },
  });
});

test('finds the numbers when the model did not', () => {
  const lost = (question: string, table = orders, rows = orderRows) => {
    const request = { ...model, values: [], calculation: 'count' as const };
    return completeChoice(question, table, rows, { chart: 'number', request, lacksValue: true });
  };
  expect(lost('What is the total amount?')?.request).toMatchObject({
    values: [4],
    calculation: 'sum',
  });
  expect(lost('How many staff had the harbour in 2024?', staff, staffRows)?.request).toMatchObject({
    values: [1],
    calculation: 'sum',
  });
  expect(lost('The weather in 2024', staff, staffRows)).toBeUndefined();
  // The table does not know the tower, so its total would be a wrong answer.
  expect(lost('What is the total amount of the tower?')).toBeUndefined();
});

test('divides a chart by what the question names', () => {
  expect(
    complete('Amount per month for each city', 'line', { labels: 1, split: 0 })?.request,
  ).toMatchObject({
    labels: 0,
    split: 1,
    period: 'month',
  });
  expect(complete('Total amount of each city', 'number')).toMatchObject({
    chart: 'bar',
    request: { labels: 1 },
  });
  expect(complete('Compare the amount of Oslo and York', 'bar')?.request).toMatchObject({
    labels: 1,
    filters: [],
  });
  // The numbers themselves are no names, except for the relation of two numbers.
  expect(complete('Amounts', 'line', { labels: 4 })?.request.labels).toBeNull();
  expect(complete('Quantity and amount', 'scatter', { labels: 1 })?.request).toMatchObject({
    labels: 3,
    values: [4],
  });
});
