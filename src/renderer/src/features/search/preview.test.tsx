import { expect, test } from 'vitest';
import { previewOf } from './preview';

const matchesOf = (text: string, word: string) =>
  [...text.matchAll(new RegExp(word, 'g'))].map(({ index }) => ({
    start: index,
    end: index + word.length,
  }));
const join = (parts: { text: string }[]) => parts.map(({ text }) => text).join('');

test('shows a short passage completely and marks the matches', () => {
  const text = 'The budget and the budget';
  expect(previewOf({ text, matches: matchesOf(text, 'budget') })).toEqual([
    { text: 'The ', isMatch: false },
    { text: 'budget', isMatch: true },
    { text: ' and the ', isMatch: false },
    { text: 'budget', isMatch: true },
  ]);
  expect(previewOf({ text, matches: [] })).toEqual([{ text, isMatch: false }]);
});

test('shows the part of a long passage with the most matches', () => {
  const filler = 'filler '.repeat(100);
  const text = `needle ${filler}first needle second needle ${filler}`;
  const parts = previewOf({ text, matches: matchesOf(text, 'needle') });
  expect(parts.filter(({ isMatch }) => isMatch)).toHaveLength(2);
  expect(join(parts)).toMatch(/^… filler .*first needle second needle .*filler …$/);
  expect(join(parts).length).toBeLessThan(370);
});

test('works at the ends and without spaces', () => {
  const start = `needle ${'filler '.repeat(100)}`;
  expect(join(previewOf({ text: start, matches: matchesOf(start, 'needle') }))).toMatch(
    /^needle .*filler …$/,
  );
  const end = `${'filler '.repeat(100)}needle`;
  expect(join(previewOf({ text: end, matches: matchesOf(end, 'needle') }))).toMatch(
    /^… filler .*needle$/,
  );
  const dense = `${'x'.repeat(500)}needle${'x'.repeat(500)}`;
  const parts = previewOf({ text: dense, matches: matchesOf(dense, 'needle') });
  expect(parts.filter(({ isMatch }) => isMatch)).toHaveLength(1);
});
