import { expect, test } from 'vitest';
import * as XLSX from 'xlsx';
import { extractCsv, extractWorkbook } from '../../../src/parser/sheet';
import { interpret } from '../../../src/parser/values';
import { extractWith } from './extract';

async function read(...input: Parameters<typeof extractWith>) {
  const { parts, segments, result } = await extractWith(...input);
  const tables = parts.flatMap(({ table }) => (table ? [table] : []));
  const rows = parts.flatMap((part) => part.rows ?? []);
  return { parts, segments, result, tables, rows };
}

function workbook(sheets: Record<string, XLSX.WorkSheet>, bookType: XLSX.BookType = 'xlsx') {
  const book = XLSX.utils.book_new();
  for (const [name, sheet] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  return XLSX.write(book, { type: 'buffer', bookType, cellStyles: true }) as Buffer;
}

test.each([
  ['12', 12, 'number'],
  ['-1,234,567.50', -1234567.5, 'number'],
  ['.5', 0.5, 'number'],
  ['1e3', 1000, 'number'],
  ['$1,200', 1200, 'number'],
  ['-€5', -5, 'number'],
  ['12%', 12, 'number'],
  ['(1,200)', -1200, 'number'],
  ['($5.50)', -5.5, 'number'],
  ['TRUE', true, 'boolean'],
  ['2025-02-28', '2025-02-28', 'date'],
  ['2025-02-28 09:30', '2025-02-28T09:30:00', 'date'],
  // Values that only look like numbers or dates.
  ['2025-02-30', '2025-02-30', 'text'],
  ['00123', '00123', 'text'],
  ['4111111111111111', '4111111111111111', 'text'],
  ['1,23', '1,23', 'text'],
  ['1.2.3', '1.2.3', 'text'],
  ['12 kg', '12 kg', 'text'],
  ['(a)', '(a)', 'text'],
  ['(-5)', '(-5)', 'text'],
  ['=1+1', '=1+1', 'text'],
])('reads %s', (text, value, type) => {
  expect(interpret(text)).toMatchObject({ value, type });
});

test.each(['xlsx', 'xls'] as const)('reads typed values from %s', async (bookType) => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Region', 'Date', 'Revenue', 'Share', 'Final', 'Notes'],
    ['North', 45658, 1200.5, 0.125, true, 'n/a'],
    ['Süd', 45659.75, -3, 1, false],
  ]);
  for (const [address, format] of [
    ['B2', 'yyyy-mm-dd'],
    ['B3', 'yyyy-mm-dd hh:mm'],
    ['C2', '"$"#,##0.00'],
    ['C3', '"$"#,##0.00'],
    ['D2', '0.0%'],
    ['D3', '0.0%'],
  ] as const) {
    (sheet[address] as XLSX.CellObject).z = format;
  }
  const { tables, rows, segments, result } = await read(
    extractWorkbook,
    workbook({ 'Umsatz 2025': sheet, Empty: XLSX.utils.aoa_to_sheet([]) }, bookType),
  );
  expect(tables).toEqual([
    {
      name: 'Umsatz 2025',
      location: { kind: 'cells', sheet: 'Umsatz 2025', range: 'A1:F3' },
      confirmed: true,
      columns: [
        { name: 'Region', type: 'text' },
        { name: 'Date', type: 'date' },
        { name: 'Revenue', type: 'number', unit: '$' },
        { name: 'Share', type: 'number', unit: '%' },
        { name: 'Final', type: 'boolean' },
        { name: 'Notes', type: 'text' },
      ],
    },
  ]);
  expect(rows).toEqual([
    { sourceRow: 2, cells: ['North', '2025-01-01', 1200.5, 12.5, true, 'n/a'] },
    { sourceRow: 3, cells: ['Süd', '2025-01-02T18:00:00', -3, 100, false, null] },
  ]);
  expect(segments).toHaveLength(1);
  expect(segments[0]?.text).toContain('North | 2025-01-01 | $1,200.50 | 12.5% | TRUE | n/a');
  expect(result.unitCount).toBe(2);
});

test('uses stored values and never calculates formulas', async () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Item', 'Total'],
    ['a', 1],
    ['b', 2],
  ]);
  sheet['B3'] = { t: 'n', v: 99, f: 'SUM(B2:B2)+WEBSERVICE("http://example.com")' };
  const { rows, segments } = await read(extractWorkbook, workbook({ S: sheet }));
  expect(rows.map(({ cells }) => cells)).toEqual([
    ['a', 1],
    ['b', 99],
  ]);
  expect(JSON.stringify(segments)).not.toContain('SUM');
});

test('finds titles, several tables and merged cells', async () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Annual figures'],
    [],
    [null, 'Region', 'Year', 'Units'],
    [null, 'North', 2024, 5],
    [null, null, 2025, 7],
    [],
    [null, 'Name', 'Age'],
    [null, 'Ana', 30],
  ]);
  sheet['!merges'] = [XLSX.utils.decode_range('B4:B5'), XLSX.utils.decode_range('A1:D1')];
  const { tables, rows, segments } = await read(extractWorkbook, workbook({ Data: sheet }));
  expect(tables.map(({ name, location }) => [name, location])).toEqual([
    ['Data', { kind: 'cells', sheet: 'Data', range: 'B3:D5' }],
    ['Data (2)', { kind: 'cells', sheet: 'Data', range: 'B7:C8' }],
  ]);
  expect(rows).toEqual([
    { sourceRow: 4, cells: ['North', 2024, 5] },
    { sourceRow: 5, cells: ['North', 2025, 7] },
    { sourceRow: 8, cells: ['Ana', 30] },
  ]);
  expect(segments[0]).toEqual({
    text: 'Annual figures',
    location: { kind: 'cells', sheet: 'Data', range: 'A1:A1' },
  });
});

test('CSV keeps text that is not certain and names columns that have no name', async () => {
  const { tables, rows } = await read(
    extractCsv,
    'code,when,either,amount\n007,13/05/2025,01/02/2025,"1,200"\n12,01/06/2025,03/04/2025,n/a\n,,,\n5,02/06/2025,,3\n',
  );
  expect(tables[0]).toMatchObject({
    name: 'file.name',
    location: { kind: 'cells', sheet: null, range: 'A1:D5' },
    columns: [
      { name: 'code', type: 'text' },
      { name: 'when', type: 'date' },
      { name: 'either', type: 'text' },
      // A mark for a missing value does not make the numbers uncertain.
      { name: 'amount', type: 'number' },
    ],
  });
  expect(rows).toEqual([
    { sourceRow: 2, cells: ['007', '2025-05-13', '01/02/2025', 1200] },
    { sourceRow: 3, cells: ['12', '2025-06-01', '03/04/2025', 'n/a'] },
    { sourceRow: 5, cells: ['5', '2025-06-02', null, 3] },
  ]);

  const unnamed = await read(extractCsv, '1,2\n3,4');
  expect(unnamed.tables[0]?.columns.map(({ name }) => name)).toEqual(['Column A', 'Column B']);
  expect(unnamed.rows).toHaveLength(2);
});

test('years can be the names of columns, and units must fit together', async () => {
  const { tables, rows } = await read(
    extractCsv,
    ',2024,2025,Price,Share\nRent,100,110,$5,50%\nEnergy,-,45,7,40%\nPaper,1,2,£3,0.1',
  );
  expect(tables[0]?.columns).toEqual([
    { name: 'Column A', type: 'text' },
    { name: '2024', type: 'number' },
    { name: '2025', type: 'number' },
    { name: 'Price', type: 'number', hasMixedUnits: true },
    { name: 'Share', type: 'number', hasMixedUnits: true },
  ]);
  expect(rows).toHaveLength(3);
  const years = await read(extractCsv, '2023,5\n2024,6\n2025,7');
  expect(years.rows).toHaveLength(3);
});

test('CSV with semicolons can use a decimal comma', async () => {
  const { rows, tables } = await read(extractCsv, 'Stadt;Preis\nKöln;1.234,50\nBonn;3,5\n');
  expect(tables[0]?.columns[1]).toEqual({ name: 'Preis', type: 'number' });
  expect(rows.map(({ cells }) => cells[1])).toEqual([1234.5, 3.5]);
});

test('a damaged CSV line does not affect the others', async () => {
  const { rows } = await read(
    extractCsv,
    'name,value\n"multi\nline",1\nshort\nextra,2,3,4\n"open "quote",5\nlast,6\n',
  );
  expect(rows[0]?.cells.slice(0, 2)).toEqual(['multi\nline', 1]);
  expect(rows.at(1)?.cells.slice(0, 2)).toEqual(['short', null]);
  expect(rows.at(2)?.cells).toEqual(['extra', 2, 3, 4]);
});

test('large files arrive in parts, and can be cancelled', async () => {
  const lines = Array.from({ length: 25_000 }, (_, index) => `name ${index},${index}`);
  const content = `name,value\n${lines.join('\n')}`;
  const { parts, rows, segments } = await read(extractCsv, content);
  expect(rows).toHaveLength(25_000);
  expect(parts.length).toBeGreaterThan(50);
  expect(Math.max(...parts.map((part) => part.rows?.length ?? 0))).toBe(500);
  expect(segments[1]?.text.startsWith('name | value\nname 20 | 20')).toBe(true);
  expect(segments[1]?.location).toEqual({ kind: 'cells', sheet: null, range: 'A22:B41' });
  await expect(
    extractWith(extractCsv, content, { signal: AbortSignal.timeout(1) }),
  ).rejects.toBeDefined();
});

test('refuses files that are not workbooks', async () => {
  const content = Buffer.from('d0cf11e0a1b11ae1', 'hex');
  await expect(extractWith(extractWorkbook, content)).rejects.toMatchObject({
    code: 'FILE_DAMAGED',
  });
});
