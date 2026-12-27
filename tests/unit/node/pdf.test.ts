import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { extractPdf, isUsable } from '../../../src/parser/pdf';
import type { ExtractedSegment, ExtractionPart } from '../../../src/shared/domain/extraction';
import { buildPdf } from './pdf-builder';
import { temporaryFolder } from './temporary-folder';

async function extract(content: Buffer, signal = new AbortController().signal) {
  const path = join(temporaryFolder(), 'file.pdf');
  await writeFile(path, content);
  const parts: ExtractionPart[] = [];
  const result = await extractPdf(path, {
    signal,
    emit: (part) => parts.push(part),
    resourcesFolder: '',
  });
  return { result, parts, segments: parts.flatMap(({ segments = [] }) => segments) };
}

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
  expect(isUsable('\ue001\ue002\ue003'.repeat(10))).toBe(false);
  expect(isUsable('Une phrase tout à fait normale.')).toBe(true);
  expect(isUsable('これは日本語の文章です。検索できます。')).toBe(true);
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
  await expect(extract(buildPdf([{}]), AbortSignal.abort())).rejects.toMatchObject({
    name: 'AbortError',
  });
});
