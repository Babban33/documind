import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { isTotalRow } from '../../../src/core/analysis/data-tables';
import { documents } from '../../../src/core/db/schema';
import { columnSource, rowSource } from '../../../src/shared/domain/tables';
import { setUpSearch } from './search-set-up';
import { numberColumn, setUpTables, textColumn } from './table-set-up';

test('describes columns with blanks, notes and totals', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const tableId = addTable(
    [textColumn('Region'), numberColumn('Revenue', '€'), { name: 'Paid', type: 'date' }],
    [
      ['North', 0.1, '2025-01-31'],
      ['South', null, '2024-12-01'],
      ['North', 0.2, null],
      ['East', 'n/a', '2025-02-01'],
      ['West', 'see note', '2025-02-01'],
      ['West', -4, '2025-02-01'],
      ['Total', 99, null],
    ],
  );
  const { columns, totalRows } = await tables.summary(tableId);
  expect(totalRows).toEqual([{ position: 6, sourceRow: 8, excerpt: null }]);
  expect(columns[0]).toEqual({
    blank: 0,
    other: 0,
    values: {
      kind: 'text',
      count: 6,
      distinct: 4,
      frequent: [
        { value: 'North', count: 2 },
        { value: 'West', count: 2 },
        { value: 'South', count: 1 },
        { value: 'East', count: 1 },
      ],
    },
  });
  expect(columns[1]).toMatchObject({
    blank: 2,
    other: 1,
    values: {
      count: 3,
      sum: -3.7,
      average: -1.23333333333,
      median: 0.1,
      minimum: { value: -4, row: { sourceRow: 7 } },
      maximum: { value: 0.2, row: { sourceRow: 4 } },
    },
  });
  expect(columns[2]).toMatchObject({
    blank: 1,
    values: { kind: 'date', minimum: { value: '2024-12-01' }, maximum: { value: '2025-02-01' } },
  });
});

test('does not add percentages, numbers that name something, or mixed currencies', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const tableId = addTable(
    [
      numberColumn('Order No.'),
      numberColumn('Share', '%'),
      { ...numberColumn('Price'), hasMixedUnits: true },
    ],
    [
      [1001, 40, 5],
      [1002, 60, 7],
    ],
  );
  const { columns } = await tables.summary(tableId);
  expect(columns[0]?.values).toMatchObject({ sum: null });
  expect(columns[1]?.values).toMatchObject({ sum: null, average: 50 });
  expect(columns[2]?.values).toBeNull();
});

test('follows values over the periods in the rows', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const tableId = addTable(
    [textColumn('Month'), textColumn('Region'), numberColumn('Revenue')],
    [
      ['Mar 2025', 'North', 300],
      ['Jan 2025', 'North', 100],
      ['Jan 2025', 'South', 100],
      ['Feb 2025', 'North', 250],
      ['Total', '', 750],
    ],
  );
  expect(await tables.summary(tableId)).toMatchObject({ periodColumn: 0, periodColumns: [] });
  expect(await tables.trend(tableId, { by: 'rows', column: 2 })).toMatchObject({
    period: 'month',
    combined: 'sum',
    change: 100,
    growth: 50,
    line: { slope: 50, fit: 1, direction: 'rising' },
    periods: [
      { label: 'Jan 2025', value: 200, change: null, growth: null, count: 2 },
      { label: 'Feb 2025', value: 250, change: 50, growth: 25, row: { sourceRow: 5 } },
      { label: 'Mar 2025', value: 300, change: 50, growth: 20 },
    ],
  });
  expect(await tables.trend(tableId, { by: 'rows', column: 2, combine: 'average' })).toMatchObject({
    combined: 'average',
    change: 200,
    growth: 200,
  });
  await expect(tables.trend(tableId, { by: 'rows', column: 1 })).rejects.toMatchObject({
    code: 'INVALID_REQUEST',
  });
});

test('follows values over the periods in the columns', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const tableId = addTable(
    [textColumn('Cost'), numberColumn('2025'), numberColumn('2024')],
    [
      ['Rent', 110, 100],
      ['Energy', 45, 50],
    ],
  );
  expect(await tables.summary(tableId)).toMatchObject({
    periodColumn: null,
    periodColumns: [2, 1],
  });
  expect(await tables.trend(tableId, { by: 'columns', row: null })).toMatchObject({
    periods: [
      { label: '2024', value: 150, count: 2, row: null },
      { label: '2025', value: 155 },
    ],
  });
  expect(await tables.trend(tableId, { by: 'columns', row: 1 })).toMatchObject({
    growth: -10,
    line: null,
    periods: [{ value: 50, column: 2, row: { sourceRow: 3 } }, { value: 45 }],
  });
});

test('calculates with a guessed table only after the user confirmed it', async () => {
  const { tables, addTable } = setUpTables(setUpSearch());
  const tableId = addTable([numberColumn('Value')], [[1], [2]], { confirmed: false });
  expect(tables.get(tableId).confirmed).toBe(false);
  expect(tables.rows(tableId, 1, 10)).toMatchObject([{ position: 1, cells: [2] }]);
  await expect(tables.summary(tableId)).rejects.toMatchObject({ code: 'TABLE_UNCONFIRMED' });

  tables.confirm(tableId);
  expect((await tables.summary(tableId)).columns[0]?.values).toMatchObject({ sum: 3 });
  tables.remove(tableId);
  expect(() => tables.get(tableId)).toThrow();
});

test('lists the tables of current versions and filters them', () => {
  const { db, library, tables, addTable } = setUpTables(setUpSearch());
  addTable([numberColumn('A')], [[1]], { name: 'Costs', documentName: 'b.xlsx' });
  addTable([numberColumn('A')], [[1]], { name: 'Sales', documentName: 'a.xlsx' });
  const list = (filter = {}) => tables.list(filter, 0, 10);
  expect(list()).toMatchObject({
    total: 2,
    items: [{ documentName: 'a.xlsx' }, { documentName: 'b.xlsx' }],
  });
  expect(tables.list({}, 1, 1)).toMatchObject({ total: 2, items: [{ name: 'Costs' }] });
  expect(list({ name: 'cost' })).toMatchObject({ total: 1, items: [{ name: 'Costs' }] });
  expect(list({ name: 'A.XLSX' })).toMatchObject({ total: 1, items: [{ name: 'Sales' }] });

  const [item] = list({ name: 'cost' }).items;
  db.update(documents)
    .set({ currentVersionId: null })
    .where(eq(documents.id, item?.documentId ?? 0))
    .run();
  expect(list().total).toBe(1);
  library.remove([list().items[0]?.documentId ?? 0]);
  expect(list().total).toBe(0);
});

test.each([
  [['Total', 5], true],
  [['', 'Grand total', 5], true],
  [['Subtotal North', 5], true],
  [['Total assets', 5], true],
  [['Net total:', 5], true],
  [['Totally new', 5], false],
  [['North', 5], false],
  [[5, 'total'], false],
])('finds rows with totals: %j', (cells, expected) => {
  expect(isTotalRow(cells)).toBe(expected);
});

test('links rows and cells to their place in the document', () => {
  const columns = [textColumn('a'), textColumn('b'), textColumn('c')];
  const row = { position: 0, sourceRow: 12, excerpt: null };
  const cells = { columns, location: { kind: 'cells' as const, sheet: 'S', range: 'B1:D20' } };
  expect(rowSource(cells, row).location).toMatchObject({ range: 'B12:D12' });
  expect(rowSource(cells, row, 2).location).toMatchObject({ range: 'D12' });
  expect(columnSource(cells, 1).location).toMatchObject({ range: 'C1:C20' });
  const section = { kind: 'section' as const, headings: ['Costs'], paragraph: 3 };
  expect(rowSource({ columns, location: section }, { ...row, excerpt: 'a | b' })).toEqual({
    location: { ...section, paragraph: 12 },
    excerpt: 'a | b',
  });
  const page = { kind: 'page' as const, page: 4 };
  expect(
    rowSource({ columns, location: page }, { position: 0, sourceRow: null, excerpt: 'a b' }),
  ).toEqual({ location: page, excerpt: 'a b' });
});
