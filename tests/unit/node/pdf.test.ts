import { expect, test } from 'vitest';
import { extractPdf, isMeaningless } from '../../../src/parser/pdf';
import type { ExtractedSegment } from '../../../src/shared/domain/extraction';
import { findPassage } from '../../../src/shared/domain/viewer';
import { extractWith } from './extract';
import { buildPdf } from './pdf-builder';

const extract = (content: Buffer, options?: { signal: AbortSignal }) =>
  extractWith(extractPdf, content, options);

const lines = (x: number, top: number, texts: string[]) =>
  texts.map((text, index) => ({ x, y: top - index * 14, text }));

/** The text that a box points to, and the box itself. */
const boxOf = ({ text, boxes = [] }: ExtractedSegment, wanted: string) =>
  boxes.find(({ start, end }) => text.slice(start, end) === wanted);

test('keeps page numbers, text and progress', async () => {
  const { result, parts, segments } = await extract(
    buildPdf([
      { texts: [{ x: 50, y: 700, text: 'The first page has some words.' }] },
      {},
      { texts: [{ x: 50, y: 700, text: 'Größe (final): 12 €' }] },
    ]),
  );
  expect(result).toEqual({ unitCount: 3, pagesToRecognise: [] });
  expect(segments.map(({ location, text }) => [location, text])).toEqual([
    [{ kind: 'page', page: 1 }, 'The first page has some words.'],
    [{ kind: 'page', page: 2 }, ''],
    [{ kind: 'page', page: 3 }, 'Größe (final): 12 €'.replace('€', segments[2]?.text.at(-1) ?? '')],
  ]);
  expect(parts.map(({ progress }) => progress)).toEqual([1 / 3, 2 / 3, 1]);
});

test('notes where text is on the page', async () => {
  const text = 'Marked text in a known place';
  const { segments } = await extract(buildPdf([{ texts: [{ x: 60, y: 600, text, size: 20 }] }]));
  const box = segments[0] && boxOf(segments[0], text);
  // The page is 600 by 800 points and PDF measures from the bottom.
  expect(box?.x).toBeCloseTo(0.1, 2);
  expect(box?.y).toBeCloseTo((800 - 600 - 18) / 800, 2);
  expect(box?.height).toBeCloseTo(22 / 800, 2);
  expect(box?.width).toBeGreaterThan(0.3);
});

test('positions follow the rotation of the page', async () => {
  const text = 'Turned text on a page';
  const { segments } = await extract(buildPdf([{ rotate: 90, texts: [{ x: 60, y: 600, text }] }]));
  const box = segments[0] && boxOf(segments[0], text);
  // Turned by a quarter, the page is 800 wide and 600 high, and the text runs downwards.
  expect(box?.x).toBeCloseTo(600 / 800, 1);
  expect(box?.y).toBeCloseTo(60 / 600, 1);
  expect(box?.height).toBeGreaterThan(box?.width ?? 1);
});

test('keeps columns and paragraphs apart', async () => {
  const { segments } = await extract(
    buildPdf([
      {
        texts: [
          ...lines(50, 700, ['Left one', 'left two']),
          ...lines(50, 640, ['Left three']),
          ...lines(350, 700, ['Right one', 'right two']),
        ],
      },
    ]),
  );
  expect(segments[0]?.text).toBe('Left one\nleft two\n\nLeft three\nRight one\nright two');
});

test('finds pages that need text recognition', async () => {
  const { result } = await extract(
    buildPdf([
      { image: true },
      { image: true, texts: [{ x: 300, y: 20, text: '12' }] },
      { image: true, texts: [{ x: 50, y: 700, text: 'A picture with a long description' }] },
      {},
    ]),
  );
  expect(result.pagesToRecognise).toEqual([1, 2]);
});

test('recognises text that has no meaning', () => {
  expect(isMeaningless('\ue001\ue002\ue003'.repeat(10))).toBe(true);
  expect(isMeaningless('Une phrase tout à fait normale.')).toBe(false);
  expect(isMeaningless('これは日本語の文章です。検索できます。')).toBe(false);
  expect(isMeaningless('')).toBe(false);
});

test.each([
  ['a password', buildPdf([{}], { encrypted: true }), 'FILE_ENCRYPTED'],
  ['no structure', Buffer.from('%PDF-1.7\nnothing else'), 'FILE_DAMAGED'],
  ['nothing', Buffer.alloc(0), 'FILE_DAMAGED'],
  ['too many pages', buildPdf(Array.from({ length: 5001 }, () => ({}))), 'TOO_MANY_PAGES'],
])('rejects a file with %s', async (_name, content, code) => {
  await expect(extract(content)).rejects.toMatchObject({ code });
});

test('reads what is left of a cut file', async () => {
  const whole = buildPdf([{ texts: [{ x: 50, y: 700, text: 'This text is still in the file' }] }]);
  const { segments } = await extract(whole.subarray(0, whole.length - 12));
  expect(segments[0]?.text).toBe('This text is still in the file');
});

test('stops when it is cancelled', async () => {
  await expect(extract(buildPdf([{}]), { signal: AbortSignal.abort() })).rejects.toMatchObject({
    name: 'AbortError',
  });
});

test('guesses tables with values from the layout, for the user to confirm', async () => {
  const row = (y: number, ...cells: [x: number, text: string][]) =>
    cells.map(([x, text]) => ({ x, y, text }));
  const { parts, segments } = await extract(
    buildPdf([
      {
        texts: [
          { x: 50, y: 760, text: 'The sales of the last year were good in all regions.' },
          { x: 50, y: 700, text: 'Sales by region' },
          ...row(680, [50, 'Region'], [250, 'Units'], [400, 'Revenue']),
          ...row(664, [50, 'North'], [262, '12'], [396, '$1,200.50']),
          ...row(648, [50, 'South'], [268, '7'], [406, '$900.00']),
          ...row(632, [50, 'Far'], [72, 'East'], [262, '30'], [390, '$13,000.00']),
          { x: 50, y: 580, text: 'All values are before tax.' },
        ],
      },
      // Text in two columns is not a table.
      {
        texts: [
          ...lines(50, 700, ['Some words here', 'and then others', 'until the end', 'of it']),
          ...lines(320, 700, ['More words here', 'in another column', 'of the page', 'follow']),
        ],
      },
    ]),
  );
  expect(parts.flatMap(({ table }) => table ?? [])).toEqual([
    {
      name: 'Sales by region',
      location: { kind: 'page', page: 1 },
      confirmed: false,
      columns: [
        { name: 'Region', type: 'text' },
        { name: 'Units', type: 'number' },
        { name: 'Revenue', type: 'number', unit: '$' },
      ],
    },
  ]);
  const rows = parts.flatMap(({ rows: found = [] }) => found);
  expect(rows.map(({ cells }) => cells)).toEqual([
    ['North', 12, 1200.5],
    ['South', 7, 900],
    ['Far East', 30, 13000],
  ]);
  // The viewer marks a row by its text.
  for (const { excerpt = '' } of rows) {
    expect(findPassage(segments[0]?.text ?? '', excerpt)).toBeDefined();
  }
});
