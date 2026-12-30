import { expect, test } from 'vitest';
import { findLayoutTables } from '../../../src/parser/layout-tables';
import { usesDecimalComma } from '../../../src/parser/values';

/** Places texts on a square page with 100 columns and 50 lines. */
function find(page: string[]) {
  let text = '';
  const boxes = page.flatMap((line, row) =>
    [...line.matchAll(/\S+(?: \S+)*/g)].map(({ 0: part, index }) => {
      const start = text.length;
      text += `${part}\n`;
      const place = { x: index / 100, y: row / 50, width: part.length / 100, height: 0.018 };
      return { start, end: start + part.length, ...place };
    }),
  );
  return findLayoutTables(text, boxes, 1).map(({ title, grid }) => ({
    title,
    rows: grid.map((cells) => cells.map((cell) => cell?.value ?? null)),
  }));
}

test('keeps gaps, titles over several columns and labels between rows', () => {
  expect(
    find([
      'Costs:',
      '            First half        ',
      'Item          2024      2025  ',
      'Rent           100       110  ',
      'Paper                      5  ',
      'Other costs                   ',
      'Travel          20            ',
      '',
      'This is a sentence below the table.',
    ]),
  ).toEqual([
    {
      title: 'First half',
      rows: [
        ['Item', 2024, 2025],
        ['Rent', 100, 110],
        ['Paper', null, 5],
        ['Other costs', null, null],
        ['Travel', 20, null],
      ],
    },
  ]);
});

test('separates tables and leaves out lists and texts', () => {
  expect(
    find([
      'a     1',
      'b     2',
      'c     3',
      '',
      '',
      '',
      'x     2025-01-01',
      'y     2025-01-02',
      'z     2025-01-03',
      '',
      '',
      '',
      '1.    Read the text',
      '2.    Close the door',
      '3.    Go home',
      '',
      '',
      '',
      'Introduction ........   1',
      'Method ..............   4',
      'Results .............   9',
      '',
      '',
      '',
      'one   1',
      'two   2',
    ]).map(({ rows }) => rows[0]),
  ).toEqual([
    ['a', 1],
    ['x', '2025-01-01'],
  ]);
});

test.each([
  [['1.234,50', '80'], true],
  [['12,5 €', 'n/a'], true],
  [['1,234', '5,678'], false],
  [['12,50', '12.50'], false],
  [['text', undefined], false],
])('knows how numbers are written: %j', (texts, expected) => {
  expect(usesDecimalComma(texts)).toBe(expected);
});
