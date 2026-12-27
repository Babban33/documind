import { describe, expect, test } from 'vitest';
import { chunkSegment, describePassage, estimateTokens } from '../../../src/core/search/chunker';
import type { SourceLocation } from '../../../src/shared/domain/location';

const page: SourceLocation = { kind: 'page', page: 3 };
const cells: SourceLocation = { kind: 'cells', sheet: 'Sales', range: 'A1:C40' };
const sentence = (index: number) =>
  `Sentence number ${index} tells us something about the project. `;
const longText = Array.from({ length: 120 }, (_, index) => sentence(index)).join('');

test.each([
  // The tokenisers of Qwen3.5 and nomic-embed count 15 and 15, 10 and 6, 3 and 6, 51 and 31.
  [
    'The annual revenue of the company grew because customers ordered more machines than before.',
    17,
  ],
  ['1234567890', 10],
  ['年度收入增长', 6],
  ['Region | Month | Revenue\nNorth 1 | 2025-01 | 10001.5\nSouth 2 | 2025-02 | $12,400.50', 43],
])('estimates the tokens of "%s"', (text, tokens) => {
  expect(estimateTokens(text)).toBe(tokens);
});

describe('text', () => {
  test('keeps short text whole', () => {
    expect(chunkSegment({ text: 'Short text.', location: page })).toMatchObject([
      { text: 'Short text.', start: 0, end: 11, location: page },
    ]);
    expect(chunkSegment({ text: ' \n ', location: page })).toEqual([]);
  });

  test('divides long text at sentences and repeats a little', () => {
    const chunks = chunkSegment({ text: longText, location: page });
    expect(chunks.length).toBeGreaterThan(3);
    for (const [index, { text, start, end, location }] of chunks.entries()) {
      expect(text).toBe(longText.slice(start, end));
      expect(location).toEqual(page);
      expect(estimateTokens(text)).toBeLessThanOrEqual(400);
      expect(text).toMatch(/^Sentence number .*project\.$/s);
      const previous = chunks[index - 1];
      if (!previous) continue;
      const overlap = longText.slice(start, previous.end);
      expect(estimateTokens(overlap)).toBeGreaterThan(20);
      expect(estimateTokens(overlap)).toBeLessThanOrEqual(60);
    }
    expect(chunks[0]?.start).toBe(0);
    expect(chunks.at(-1)?.end).toBe(longText.trimEnd().length);
  });

  test('ends with a paragraph when the passage is long enough', () => {
    const first = Array.from({ length: 26 }, (_, index) => sentence(index)).join('');
    const text = `${first.trimEnd()}\n\n${longText}`;
    expect(chunkSegment({ text, location: page })[0]?.text).toBe(first.trimEnd());
  });

  test.each([
    ['without spaces', 'x'.repeat(9000)],
    ['of digits', '7'.repeat(3000)],
    ['of emoji', '😀'.repeat(2000)],
    ['of Chinese', '年度收入增长。'.repeat(400)],
    ['of empty lines', `start${'\n'.repeat(3000)}end`],
  ])('divides text %s without losing any of it', (_name, text) => {
    const chunks = chunkSegment({ text, location: page });
    let covered = 0;
    for (const chunk of chunks) {
      expect(estimateTokens(chunk.text)).toBeLessThanOrEqual(400);
      expect(text.slice(covered, chunk.start).trim()).toBe('');
      expect(chunk.text.isWellFormed()).toBe(true);
      covered = Math.max(covered, chunk.end);
    }
    expect(text.slice(covered).trim()).toBe('');
  });

  test('gives the exact lines', () => {
    const lines = Array.from(
      { length: 90 },
      (_, index) => `Line ${index + 11} has some words in it.`,
    );
    const location: SourceLocation = { kind: 'lines', start: 11, end: 100, headings: ['Notes'] };
    const chunks = chunkSegment({ text: lines.join('\n'), location });
    expect(chunks.length).toBeGreaterThan(1);
    for (const { text, location: found } of chunks) {
      const numbers = text.match(/(?<=Line )\d+/g)?.map(Number);
      expect(found).toMatchObject({ kind: 'lines', start: numbers?.[0], end: numbers?.at(-1) });
    }
  });
});

describe('tables', () => {
  const header = 'Region | Month | Revenue\n';
  const row = (index: number) => `North ${index} | 2025-01 | ${10_000 + index}.5`;
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => row(index)).join('\n');

  test('keeps a block of rows whole', () => {
    const text = header + rows(20);
    expect(chunkSegment({ text, location: cells })).toMatchObject([{ text, location: cells }]);
  });

  test('repeats the column names in each part of a long block', () => {
    const text = header + rows(150);
    const chunks = chunkSegment({ text, location: cells });
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.text).toBe(header + text.slice(chunk.start, chunk.end));
      expect(chunk.text.slice(header.length)).toMatch(
        /^North \d+ \| 2025-01 \| \d+\.5(\nNorth .*)*$/,
      );
    }
    const found = chunks.flatMap((chunk) => chunk.text.split('\n').slice(1));
    expect(found).toEqual(rows(150).split('\n'));
  });
});

describe('hashes', () => {
  const hashes = (text: string, location: SourceLocation = page) =>
    chunkSegment({ text, location }).map(({ hash }) => hash);

  test('are the same for the same text, even on another page', () => {
    expect(hashes(longText)).toEqual(hashes(longText));
    expect(hashes(longText)).toEqual(hashes(longText, { kind: 'page', page: 9 }));
  });

  test('change only where the text changes', () => {
    const before = hashes(longText);
    const after = hashes(longText.replace('number 118 tells', 'number 118 says'));
    expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
    expect(after.at(-1)).not.toBe(before.at(-1));
  });

  test('include the headings, which change the meaning', () => {
    const section = (heading: string): SourceLocation => ({
      kind: 'section',
      headings: ['Report', heading],
      paragraph: 4,
    });
    const text = 'It grew by 12%.';
    expect(hashes(text, section('Revenue'))).not.toEqual(hashes(text, section('Costs')));
    expect(describePassage({ text, location: section('Revenue') })).toBe(
      'Report > Revenue\nIt grew by 12%.',
    );
  });
});
