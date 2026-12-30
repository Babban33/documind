import { expect, test } from 'vitest';
import { findValues, keyOf } from '../../../src/core/insights/value-rules';
import type { ValueKind } from '../../../src/shared/domain/insights';

const find = (kind: ValueKind, text: string) =>
  findValues(text, false)
    .filter((found) => found.kind === kind)
    .map(({ value }) => value);

test.each<[ValueKind, string, string[]]>([
  ['email', 'Write to anna.berg+hr@example.co.uk, please.', ['anna.berg+hr@example.co.uk']],
  ['email', 'Follow @kestrel or see a@b', []],
  [
    'url',
    'See https://example.org/a?b=1. Or (www.example.com).',
    ['https://example.org/a?b=1', 'www.example.com'],
  ],
  [
    'phone',
    'Call +49 (421) 555-0187 or 0049 421 5550188.',
    ['+49 (421) 555-0187', '0049 421 5550188'],
  ],
  ['phone', 'Tel.: 0421 555 0187, order 0421 555 0187', ['0421 555 0187']],
  ['phone', 'The year 2024 and the number 12345678', []],
  ['account', 'Pay to DE89 3704 0044 0532 0130 00 now', ['DE89 3704 0044 0532 0130 00']],
  ['account', 'Wrong digits: DE88 3704 0044 0532 0130 00', []],
  ['date', 'From 2024-03-01 to 31.12.2027 or 3/14/25', ['2024-03-01', '31.12.2027', '3/14/25']],
  [
    'date',
    'On 1 March 2024, March 3rd, 2024 and 2nd of May 2025',
    ['1 March 2024', 'March 3rd, 2024', '2nd of May 2025'],
  ],
  [
    'date',
    'Am 1. März 2024, le 14 juillet 2023, el 3 de mayo de 2022',
    ['1. März 2024', '14 juillet 2023', '3 de mayo de 2022'],
  ],
  ['date', 'Version 1.2.3, 45.13.2024, 192.168.10.12 and 2024-13-01', []],
  ['amount', 'It costs €1,200.50, 8.400 € or 3,100 euros', ['€1,200.50', '8.400 €', '3,100 euros']],
  ['amount', 'Sales of USD 4.2 million and 12 Mio. EUR', ['USD 4.2 million', '12 Mio. EUR']],
  ['amount', 'It has 12 rooms and costs EUR nothing', []],
  ['reference', 'Invoice RE-2023-1187 for bikes ET5-20310', ['RE-2023-1187', 'ET5-20310']],
  ['reference', 'The A4 page about COVID-19 and Q3/24', []],
])('finds %s in "%s"', (kind, text, expected) => {
  expect(find(kind, text)).toEqual(expected);
});

test('finds names of values in lines', () => {
  const text = [
    'Invoice number: RE-2023-1187',
    '- **Due date:** 1 March 2024',
    'Kunde: Nordfeld GmbH',
    'The following applies: nothing.',
    'Meeting at 10:30',
    'https://example.org',
    'If this happens, do that: call us',
    'lower case: text',
    'Notes:',
  ].join('\n');
  const fields = findValues(text, false).filter(({ kind }) => kind === 'field');
  expect(fields.map(({ label, value }) => [label, value])).toEqual([
    ['Invoice number', 'RE-2023-1187'],
    ['Due date', '1 March 2024'],
    ['Kunde', 'Nordfeld GmbH'],
  ]);
});

test('every value is an exact part of the text', () => {
  const text =
    'Contract: VT-2024-001  of 5 May 2024\nRent:   8 400,00 €  \nMail: a.b@example.org; www.example.org/x_y';
  const found = findValues(text, false);
  expect(found.length).toBeGreaterThan(6);
  for (const { value } of found) expect(text).toContain(value);
});

test('reads only addresses from the rows of a table', () => {
  const text = 'Name | Mail | Paid\nAnna | anna@example.org | 1,200 €';
  expect(findValues(text, true)).toEqual([
    { kind: 'email', label: null, value: 'anna@example.org' },
  ]);
});

test('joins values that only differ in case and spaces', () => {
  expect(keyOf({ label: 'Due Date', value: '1  March 2024' })).toBe(
    keyOf({ label: 'due date', value: '1 march 2024' }),
  );
  expect(keyOf({ label: 'Start', value: '1 March 2024' })).not.toBe(
    keyOf({ label: 'End', value: '1 March 2024' }),
  );
});

test.each(['1 ', '1.', 'A-1', 'a:', 'a@', 'a.', '+1 ', 'A: b ', `${'x'.repeat(40)} `, 'http://'])(
  'does not take long for a text that repeats "%s"',
  (piece) => {
    const start = performance.now();
    findValues(piece.repeat(20_000 / piece.length), false);
    expect(performance.now() - start).toBeLessThan(500);
  },
);
