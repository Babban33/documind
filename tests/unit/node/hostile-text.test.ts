import { expect, test } from 'vitest';
import { harmless } from '../../../src/core/answering/prompts';
import { findValues } from '../../../src/core/insights/value-rules';
import { findTerms, readWords } from '../../../src/core/insights/words';
import { chunkSegment } from '../../../src/core/search/chunker';
import { extractCsv } from '../../../src/parser/sheet';
import { extractMarkdown, extractText } from '../../../src/parser/text';
import { extractWith } from './extract';

/*
 * A pattern that reads the same characters again and again makes a small document block its
 * process for minutes. Each of these texts repeats what such a pattern looks for.
 */
const pieces = [
  ...' \n\t#|-*_`[]<>().,;:"\'\\@€1',
  ...['# ', '| ', '--|', '](', '1.', '1,', '1;', '"a', '"\n', '"";', 'a@', 'a.', 'a-', '€1 '],
  ...['= ', ' \n', '\u0301', '😀', 'A1', 'Jan ', '1 Jan ', 'a b ', 'a: ', '|-', '</', 'www.'],
  ...['+1 ', '; ', 'a\n', '1,1;\n', '-1', '1 000 ', 'S1', '<|', '\\|', '* ', '1-', 'A-'],
];
/** What comes before and after decides which part of a reader sees the rest. */
const frames = [
  ['', ''],
  ['x;y\n', 'x'],
  ['a|b\n-|-\n', 'x'],
  ['# a', 'x'],
  ['a;1,5', 'x;'],
  ['Label: a', '!'],
] as const;

const page = { kind: 'page', page: 1 } as const;
const readers: [string, number, (text: string) => unknown][] = [
  ['text files', 100_000, (text) => extractWith(extractText, text)],
  ['Markdown files', 100_000, (text) => extractWith(extractMarkdown, text)],
  ['CSV files', 100_000, (text) => extractWith(extractCsv, text)],
  ['passages', 100_000, (text) => chunkSegment({ text, location: page })],
  ['words', 100_000, (text) => readWords([text])],
  ['terms', 100_000, (text) => findTerms([text], 50)],
  ['quotations', 100_000, (text) => harmless(text)],
  // Values are only looked for in single passages.
  ['values', 5_000, (text) => findValues(text, false)],
];

test.each(readers)(
  'the time for %s grows with their length only',
  async (_name, size, read) => {
    for (const piece of pieces) {
      for (const [before, after] of frames) {
        const text = before + piece.repeat(size / piece.length) + after;
        const start = performance.now();
        await read(text);
        const time = performance.now() - start;
        // Usually below 100 ms. The patterns that this found needed 5 seconds and more.
        expect(time, JSON.stringify(before + piece)).toBeLessThan(2000);
      }
    }
  },
  60_000,
);
