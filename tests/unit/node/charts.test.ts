import { expect, test } from 'vitest';
import {
  applyFilters,
  calculateChart,
  calculateValue,
  toBins,
} from '../../../src/core/analysis/charts';
import { chartDataSchema } from '../../../src/shared/domain/chart';
import {
  type ChartRequest,
  chartRequestSchema,
  type RowFilter,
  suggestChart,
} from '../../../src/shared/domain/chart-request';
import type { CellValue, TableColumn } from '../../../src/shared/domain/documents';
import type { TableRow } from '../../../src/shared/domain/tables';
import type { ErrorCode } from '../../../src/shared/errors';
import { setUpSearch } from './search-set-up';
import { numberColumn, setUpTables, textColumn } from './table-set-up';

const toRows = (cells: CellValue[][]): TableRow[] =>
  cells.map((row, position) => ({ position, sourceRow: position + 2, excerpt: null, cells: row }));

const columns = [
  textColumn('Month'),
  textColumn('Region'),
  numberColumn('Revenue', '€'),
  numberColumn('Visits'),
  numberColumn('Margin', '%'),
];
const sales = toRows([
  ['Feb 2025', 'North', 0.2, 20, 10],
  ['Jan 2025', 'North', 0.1, 10, 20],
  ['Jan 2025', 'South', 5, 30, 30],
  ['Feb 2025', 'South', null, 40, 40],
]);
const base: ChartRequest = {
  kind: 'bar',
  labels: 1,
  period: null,
  values: [2],
  split: null,
  calculation: 'sum',
  filters: [],
};
const draw = (request: Partial<ChartRequest>, rows = sales, own: TableColumn[] = columns) => {
  const chart = calculateChart({ columns: own }, rows, { ...base, ...request });
  // Everything that is drawn has to fit the catalog of the interface.
  chartDataSchema.parse(chart.data);
  return chart;
};
const failure = (request: Partial<ChartRequest>, rows = sales, own = columns): ErrorCode | '' => {
  try {
    draw(request, rows, own);
    return '';
  } catch (error) {
    return (error as { code: ErrorCode }).code;
  }
};

test('adds up exactly and sorts names by size', () => {
  const chart = draw({});
  expect(chart).toMatchObject({
    title: 'Total Revenue by Region',
    xLabel: 'Region',
    yLabel: 'Revenue (€)',
    unit: '€',
    rowCount: 4,
    notes: [],
    data: { labels: ['South', 'North'], series: [{ name: 'Revenue', values: [5, 0.3] }] },
  });
});

test('sorts periods by time and keeps gaps instead of zeros', () => {
  const { data, title } = draw({ kind: 'line', labels: 0, split: 1 });
  expect(title).toBe('Total Revenue by Month and Region');
  expect(data).toEqual({
    kind: 'line',
    labels: ['Jan 2025', 'Feb 2025'],
    series: [
      { name: 'North', values: [0.1, 0.2] },
      { name: 'South', values: [5, null] },
    ],
  });
});

test('joins dates to the period that was asked for', () => {
  const own: TableColumn[] = [{ name: 'Day', type: 'date' }, numberColumn('Amount')];
  const rows = toRows([
    ['2025-04-01', 1],
    ['2024-12-31', 2],
    ['2025-01-01', 3],
    ['2025-02-10', 4],
  ]);
  const join = (period: ChartRequest['period']) =>
    draw({ kind: 'line', labels: 0, values: [1], period }, rows, own);
  expect(join(null).data).toMatchObject({ labels: { length: 4 } });
  expect(join('month')).toMatchObject({
    title: 'Total Amount by month',
    xLabel: 'Month',
    data: { labels: ['Dec 2024', 'Jan 2025', 'Feb 2025', 'Apr 2025'] },
  });
  expect(join('quarter').data).toMatchObject({
    labels: ['Q4 2024', 'Q1 2025', 'Q2 2025'],
    series: [{ values: [2, 7, 1] }],
  });
  expect(join('year').data).toMatchObject({
    labels: ['2024', '2025'],
    series: [{ values: [2, 8] }],
  });
  // Months cannot be divided into days, and quarters are made of months.
  expect(draw({ kind: 'line', labels: 0, period: 'month' }).data).toMatchObject({
    labels: ['Jan 2025', 'Feb 2025'],
  });
  expect(draw({ labels: 0, period: 'quarter' }).data).toMatchObject({ labels: ['Q1 2025'] });
});

test('counts rows, compares columns and uses the names of columns as labels', () => {
  expect(draw({ values: [], calculation: 'count' })).toMatchObject({
    title: 'Number of rows by Region',
    data: { series: [{ values: [2, 2] }] },
  });
  expect(draw({ values: [3], calculation: 'average' }).data).toMatchObject({
    series: [{ values: [35, 15] }],
  });

  const wide = [textColumn('Region'), numberColumn('2024'), numberColumn('2025')];
  const rows = toRows([
    ['North', 1, 2],
    ['South', 3, 5],
  ]);
  expect(draw({ kind: 'line', labels: 'columns', values: [1, 2] }, rows, wide)).toMatchObject({
    title: 'Total values from 2024 to 2025',
    data: { labels: ['2024', '2025'], series: [{ values: [4, 7] }] },
  });
  expect(draw({ labels: 0, values: [1, 2] }, rows, wide).data).toMatchObject({
    labels: ['South', 'North'],
    series: [
      { name: '2024', values: [3, 1] },
      { name: '2025', values: [5, 2] },
    ],
  });
});

test('never adds up percentages', () => {
  const chart = draw({ values: [4] });
  expect(chart.title).toBe('Average Margin by Region');
  expect(chart.data).toMatchObject({ labels: ['South', 'North'], series: [{ values: [35, 15] }] });
  expect(chart.notes).toEqual(['These values cannot be added up, so the chart shows averages.']);
});

test('shows shares, relations and distributions', () => {
  expect(draw({ kind: 'pie' }).data).toEqual({
    kind: 'pie',
    slices: [
      { name: 'South', value: 5 },
      { name: 'North', value: 0.3 },
    ],
  });
  expect(draw({ kind: 'scatter', labels: 3, values: [2] })).toMatchObject({
    title: 'Revenue and Visits',
    xLabel: 'Visits',
    data: {
      series: [
        {
          points: [
            [20, 0.2],
            [10, 0.1],
            [30, 5],
          ],
        },
      ],
    },
  });
  expect(draw({ kind: 'histogram', labels: null, values: [3] })).toMatchObject({
    title: 'Distribution of Visits',
    yLabel: 'Number of rows',
    data: { kind: 'histogram' },
  });
});

test('says what is left out of a chart', () => {
  const many = toRows(Array.from({ length: 40 }, (_, index) => ['', `Shop ${index}`, index + 1]));
  const bars = draw({}, many);
  expect(bars.data).toMatchObject({ labels: { length: 30, 0: 'Shop 39' } });
  expect(bars.notes[0]).toContain('has 40 different values');

  const pie = draw({ kind: 'pie' }, many);
  // The parts still make up the whole.
  const total =
    pie.data.kind === 'pie' && pie.data.slices.reduce((all, { value }) => all + value, 0);
  expect(total).toBe((40 * 41) / 2);
  expect(pie.data).toMatchObject({ slices: { length: 8, 7: { name: 'Other' } } });
  expect(pie.notes).toEqual(['"Other" holds the 33 smallest parts.']);

  const divided = draw({ labels: 0, split: 1 }, many);
  expect(divided.data).toMatchObject({ series: { length: 8 } });
  expect(divided.notes[0]).toContain('the 8 with the most rows');
});

test('explains why a chart is not possible', () => {
  const mixed = { ...numberColumn('Price'), hasMixedUnits: true };
  expect(failure({ values: [0] })).toBe('CHART_NO_NUMBERS');
  expect(failure({ values: [9] })).toBe('INVALID_REQUEST');
  expect(failure({ labels: 9 })).toBe('CHART_NO_LABELS');
  expect(failure({ labels: null })).toBe('CHART_NO_LABELS');
  expect(failure({ values: [2, 3] })).toBe('CHART_MIXED_UNITS');
  expect(failure({ values: [0] }, sales, [mixed])).toBe('CHART_MIXED_UNITS');
  expect(failure({ kind: 'scatter', labels: 0 })).toBe('CHART_NO_NUMBERS');
  expect(failure({ kind: 'histogram', labels: null, values: [] })).toBe('CHART_NO_NUMBERS');
  expect(failure({ kind: 'pie', calculation: 'average' })).toBe('CHART_NO_SHARES');
  expect(failure({ kind: 'pie' }, toRows([['', 'North', -1]]))).toBe('CHART_NEGATIVE_SHARES');
  expect(failure({ kind: 'line' }, sales.slice(0, 1))).toBe('NOT_ENOUGH_DATA');
  const filter: RowFilter = { column: 1, operator: 'is', value: 'East' };
  expect(failure({ filters: [filter] })).toBe('CHART_NO_ROWS');
  expect(failure({ filters: [{ ...filter, column: 9 }] })).toBe('INVALID_REQUEST');
  expect(failure({}, toRows([['', 'North', null]]))).toBe('CHART_NO_NUMBERS');
});

test('a request can only name columns, never values of the result', () => {
  expect(chartRequestSchema.safeParse(base).success).toBe(true);
  expect(chartRequestSchema.safeParse({ ...base, data: [1, 2] }).success).toBe(false);
  expect(chartRequestSchema.safeParse({ ...base, kind: 'radar' }).success).toBe(false);
  expect(chartRequestSchema.safeParse({ ...base, values: [-1] }).success).toBe(false);
});

test('compares text, numbers and dates in conditions', () => {
  const own = [textColumn('Name'), numberColumn('Price', '€'), { name: 'Day', type: 'date' }];
  const table = { columns: own as TableColumn[] };
  const rows = toRows([
    ['Desk', 1200, '2025-03-31'],
    ['Office chair', 80, '2025-04-01'],
    [null, null, null],
  ]);
  const find = (column: number, operator: RowFilter['operator'], value: string) =>
    applyFilters(rows, [{ column, operator, value }], table).map(({ position }) => position);
  expect(find(0, 'is', ' desk ')).toEqual([0]);
  expect(find(0, 'isNot', 'desk')).toEqual([1, 2]);
  expect(find(0, 'contains', 'CHAIR')).toEqual([1]);
  expect(find(1, 'atLeast', '1,200 €')).toEqual([0]);
  expect(find(1, 'atMost', '100')).toEqual([1]);
  expect(find(1, 'is', '80')).toEqual([1]);
  expect(find(2, 'atMost', '2025-03')).toEqual([0]);
  expect(find(2, 'atLeast', '2025-04')).toEqual([1]);
  expect(() => find(1, 'atLeast', 'cheap')).toThrow();
});

test('calculates single values and names the row of an extreme', () => {
  const value = (column: number | null, calculation: ChartRequest['calculation']) =>
    calculateValue({ columns }, sales, { column, calculation, filters: [] });
  expect(value(2, 'sum')).toEqual({ value: 5.3, calculation: 'sum', rowCount: 4 });
  expect(value(2, 'maximum')).toMatchObject({ value: 5, row: { position: 2 } });
  expect(value(2, 'count')).toMatchObject({ value: 3 });
  expect(value(null, 'sum')).toMatchObject({ value: 4, calculation: 'count' });
  expect(value(4, 'sum')).toMatchObject({ value: 25, calculation: 'average' });
});

test('divides numbers into round parts that hold every value', () => {
  const total = (bins: { count: number }[]) => bins.reduce((all, { count }) => all + count, 0);
  const small = toBins([0.1, 0.2, 0.3, 0.3]);
  expect(total(small)).toBe(4);
  expect(small.every(({ from, to }) => to > from)).toBe(true);
  expect(toBins([5, 5, 5])).toEqual([expect.objectContaining({ count: 3 })]);
  expect(total(toBins([-10, 0, 10]))).toBe(3);
  const many = toBins(Array.from({ length: 10_000 }, (_, index) => index));
  expect(total(many)).toBe(10_000);
  expect(many.length).toBeLessThanOrEqual(31);
});

test('suggests a chart that suits the table and can be drawn', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const suggest = async (own: TableColumn[], cells: CellValue[][]) => {
    const tableId = addTable(own, cells);
    const chart = suggestChart(tables.get(tableId), await tables.summary(tableId));
    if (chart) await tables.chart(tableId, chart);
    return chart;
  };
  expect(
    await suggest(
      columns,
      sales.map(({ cells }) => cells),
    ),
  ).toMatchObject({ kind: 'line', labels: 0, values: [2] });
  const names = [textColumn('Item'), numberColumn('Price')];
  expect(
    await suggest(names, [
      ['Desk', 5],
      ['Chair', 7],
    ]),
  ).toMatchObject({ kind: 'bar', labels: 0, values: [1] });
  expect(
    await suggest(
      [textColumn('Item'), numberColumn('2024'), numberColumn('2025')],
      [
        ['Desk', 5, 6],
        ['Chair', 7, 8],
      ],
    ),
  ).toMatchObject({ kind: 'line', labels: 'columns', values: [1, 2], split: 0 });
  expect(await suggest([numberColumn('Price')], [[5], [7]])).toMatchObject({ kind: 'histogram' });
  expect(await suggest([textColumn('Item')], [['Desk'], ['Desk']])).toBeUndefined();
});
