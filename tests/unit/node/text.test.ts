import { expect, test } from 'vitest';
import { groupBlocks } from '../../../src/parser/blocks';
import { decodeText, extractMarkdown, extractText } from '../../../src/parser/text';
import { extractWith } from './extract';

test.each([
  ['UTF-8', Buffer.from('Größe 日本語 привет')],
  ['UTF-8 with a mark', Buffer.from('\ufeffGröße 日本語 привет')],
  ['UTF-16', Buffer.from('\ufeffGröße 日本語 привет', 'utf16le')],
  ['UTF-16, high byte first', Buffer.from('\ufeffGröße 日本語 привет', 'utf16le').swap16()],
])('reads %s', (_name, content) => {
  expect(decodeText(content)).toBe('Größe 日本語 привет');
});

test('guesses older encodings', () => {
  const western = Buffer.from('Die Größe der Straße über dem Fluß, für später notiert.', 'latin1');
  expect(decodeText(western)).toContain('Größe der Straße über');
  // "Привет, это обычный русский текст для проверки" in the Windows encoding for Cyrillic.
  const cyrillic = Buffer.from(
    'cff0e8e2e5f22c20fdf2ee20eee1fbf7edfbe920f0f3f1f1eae8e920f2e5eaf1f220e4ebff20eff0eee2e5f0eae8',
    'hex',
  );
  expect(decodeText(cyrillic)).toBe('Привет, это обычный русский текст для проверки');
});

test('text keeps line numbers and every line ending', async () => {
  const { segments } = await extractWith(extractText, 'one\r\ntwo\rthree\n\n\nsix');
  expect(segments).toEqual([
    {
      text: 'one\ntwo\nthree\n\n\nsix',
      location: { kind: 'lines', start: 1, end: 6, headings: [] },
    },
  ]);
});

test('long text becomes several segments that cover every line once', async () => {
  const lines = Array.from({ length: 500 }, (_, index) => `Line ${index + 1} has a few words.`);
  const { segments, parts } = await extractWith(extractText, lines.join('\n'));
  expect(segments.map(({ text }) => text).join('\n')).toBe(lines.join('\n'));
  let expected = 1;
  for (const { text, location } of segments) {
    if (location.kind !== 'lines') throw new Error('Wrong kind');
    expect(location.start).toBe(expected);
    expect(text.split('\n')).toHaveLength(location.end - location.start + 1);
    expect(text.length).toBeLessThanOrEqual(2000);
    expected = location.end + 1;
  }
  expect(parts.at(-1)?.progress).toBe(1);
});

test('a single very long line is cut at spaces', () => {
  const text = 'word '.repeat(1000).trim();
  const groups = [...groupBlocks([{ text, position: 7 }])];
  expect(groups.length).toBeGreaterThan(2);
  expect(groups.map((group) => group.text).join(' ')).toBe(text);
  expect(groups.every(({ first, last }) => first === 7 && last === 7)).toBe(true);
  expect([...groupBlocks([{ text: 'x'.repeat(4500), position: 1 }])]).toHaveLength(3);
});

test('Markdown is divided at headings', async () => {
  const source = [
    '# Plan', // 1
    '', // 2
    'Intro with **bold** text.', // 3
    '## Budget ##', // 4
    '```sh', // 5
    '# not a heading', // 6
    '```', // 7
    'Costs', // 8
    '-----', // 9
    'Last words', // 10
    'New part', // 11
    '========', // 12
    '- item', // 13
  ].join('\n');
  const { segments } = await extractWith(extractMarkdown, source);
  const location = (start: number, end: number, ...headings: string[]) => ({
    kind: 'lines',
    start,
    end,
    headings,
  });
  expect(segments).toEqual([
    { text: 'Plan\n\nIntro with **bold** text.', location: location(1, 3, 'Plan') },
    { text: 'Budget\n```sh\n# not a heading\n```', location: location(4, 7, 'Plan', 'Budget') },
    { text: 'Costs\n-----\nLast words', location: location(8, 10, 'Plan', 'Costs') },
    { text: 'New part\n========\n- item', location: location(11, 13, 'New part') },
  ]);
});

test('HTML in Markdown stays plain text', async () => {
  const hostile = '<script>alert(1)</script>\n\u0000[link](javascript:alert(1))';
  const { segments } = await extractWith(extractMarkdown, hostile);
  expect(segments[0]?.text).toBe('<script>alert(1)</script>\n[link](javascript:alert(1))');
});

test('finds tables in Markdown', async () => {
  const lines = [
    '# Budget',
    '',
    '| Item | **Amount** |',
    '| :--- | ---: |',
    '| Rent \\| heat | 1,200 |',
    '| Paper | 80 |',
    '',
    '```',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '```',
  ];
  const { parts } = await extractWith(extractMarkdown, lines.join('\n'));
  expect(parts.flatMap(({ table }) => table ?? [])).toEqual([
    {
      name: 'Budget',
      location: { kind: 'lines', start: 3, end: 6, headings: ['Budget'] },
      confirmed: true,
      columns: [
        { name: 'Item', type: 'text' },
        { name: 'Amount', type: 'number' },
      ],
    },
  ]);
  expect(parts.flatMap(({ rows = [] }) => rows)).toEqual([
    { sourceRow: 5, excerpt: '| Rent \\| heat | 1,200 |', cells: ['Rent | heat', 1200] },
    { sourceRow: 6, excerpt: '| Paper | 80 |', cells: ['Paper', 80] },
  ]);
});
