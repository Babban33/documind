import { expect, test } from 'vitest';
import { loadCitations, saveCitations } from '../../../src/core/answering/citation-store';
import { checkAnswer } from '../../../src/core/answering/citations';
import type { Evidence } from '../../../src/core/answering/evidence';
import { conversations, messages, segments } from '../../../src/core/db/schema';
import { setUpSearch } from './search-set-up';

const passage = (tag: number, text: string, more: Partial<Evidence> = {}) =>
  ({
    tag,
    text,
    documentName: `${'abcd'[tag - 1]}.pdf`,
    folderPath: '',
    location: { kind: 'page', page: 40 + tag },
    ...more,
  }) as Evidence;

const evidence = [
  passage(1, 'The rent is 8,400 euros per month. The landlord pays for the roof.'),
  passage(2, 'Sales reached 4.2 million euros in 2023, an increase of 12 percent.'),
  passage(3, 'She said: “We will never\nsell the brand.” It took five hours.'),
  passage(4, 'It took 5 hours, not 0.500'),
];
const check = (answer: string) => checkAnswer(answer, evidence).text;

test('numbers the citations in the order of the text', () => {
  const answer =
    'Sales were 4.2 million euros [S2]. The rent is 8,400 euros [S1]. It is monthly [S1].';
  const { text, cited } = checkAnswer(answer, evidence);
  expect(text).toBe(
    'Sales were 4.2 million euros [[1]]. The rent is 8,400 euros [[2]]. It is monthly [[2]].',
  );
  expect(cited.map(({ tag }) => tag)).toEqual([2, 1]);
});

test.each([
  ['A roof exists here [S1][S3].', 'A roof exists here [[1]] [[2]].'],
  ['A roof exists here [S1, S3].', 'A roof exists here [[1]] [[2]].'],
  ['A roof exists here [S1; 3].', 'A roof exists here [[1]] [[2]].'],
  ['A roof exists here. [s1] [S1]', 'A roof exists here. [[1]]'],
  ['A roof exists here [Source 1] [Source S3].', 'A roof exists here [[1]] [[2]].'],
  ['A roof exists here.\n[S1] [S3]\nIn short:', 'A roof exists here. [[1]] [[2]]\nIn short:'],
  ['A roof exists here.\n\n[a.pdf] [C.pdf]', 'A roof exists here. [[1]] [[2]]'],
  ['* **Lease agreements and their terms**', '* **Lease agreements and their terms**'],
  ['*   **S1**: The rent is monthly.', '*   The rent is monthly. [[1]]'],
  ['1. [S1] [S3] The rent is monthly.', '1. The rent is monthly. [[1]] [[2]]'],
  // Sources with a line of their own belong to the statement next to them.
  ['The rent is monthly.\n\n**Source:** [S1]', 'The rent is monthly. [[1]]'],
  ['The rent is monthly.\nSources: S1, S3', 'The rent is monthly. [[1]] [[2]]'],
  [
    '**Rent**\n\n* **Source:** [S1]\n    * The rent is monthly.\n    * It is due early.\n* **Source:** [S3]\n    * A roof exists.',
    '**Rent**\n\n* The rent is monthly. [[1]]\n* It is due early. [[1]]\n* A roof exists. [[2]]',
  ],
  ['**Rent**\nSource: [S1]\nThe rent is monthly.', '**Rent**\nThe rent is monthly. [[1]]'],
  ['A roof exists here [S1].\n[NO_ANSWER]', 'A roof exists here [[1]].'],
  ['A roof exists [here](a.pdf) [S1].', 'A roof exists [here](a.pdf) [[1]].'],
  // A source in the middle of a sentence supports all of it, but not the next one.
  [
    'The rent [S1] is 8,400 euros. It rises quickly every year.',
    'The rent [[1]] is 8,400 euros. It rises quickly every year. [[interpretation]]',
  ],
  [
    'The rent is monthly [S1], and sales reached 4.2 million euros [S2].',
    'The rent is monthly [[1]], and sales reached 4.2 million euros [[2]].',
  ],
  [
    'Source S1 names a rent, while sources S2 and S3 do not.',
    'Source [[1]] names a rent, while sources [[2]] and [[3]] do not.',
  ],
  [
    'The files are in Amazon S3 storage [S1].',
    'The files are in Amazon S3 storage [[unconfirmed]] [[1]].',
  ],
  ['The rent is €8,400 per month [S1].', 'The rent is €8,400 per month [[1]].'],
  ['The rent is $8,400 per month [S1].', 'The rent is $8,400 per month [[unconfirmed]] [[1]].'],
  ['The rent is $8,400 per month.', 'The rent is $8,400 per month. [[unconfirmed]] [[1]]'],
  // A source at the end of a paragraph supports all of it.
  [
    'The rent is monthly. The roof is included too. [S1]',
    'The rent is monthly. The roof is included too. [[1]]',
  ],
])('understands the ways to write tags: %s', (answer, expected) => {
  expect(check(answer)).toBe(expected);
});

test('removes invented tags and marks', () => {
  const { text, cited } = checkAnswer(
    'The roof was repaired yesterday [S9]. The landlord pays for it [S1, S7]. All is fine now [[2]] [[interpretation]] [S0].',
    evidence,
  );
  expect(text).toBe(
    'The roof was repaired yesterday [[interpretation]]. The landlord pays for it [[1]]. All is fine now [[interpretation]].',
  );
  expect(cited.map(({ tag }) => tag)).toEqual([1]);
});

test('marks numbers that are not in the source', () => {
  expect(check('The rent is 8,500 euros [S1].')).toBe(
    'The rent is 8,500 euros [[unconfirmed]] [[1]].',
  );
  // The number is in a different source than the one that the model gave.
  expect(check('Sales grew by 12 percent [S1].')).toContain('[[unconfirmed]]');
  expect(check('Sales grew by 12 percent [S1] [S2].')).not.toContain('[[unconfirmed]]');
  // Only the statement that is wrong is marked.
  expect(check('Sales grew by 12 percent. The difference is 450,000 euros. [S2]')).toBe(
    'Sales grew by 12 percent. The difference is 450,000 euros. [[unconfirmed]] [[1]]',
  );
});

test.each([
  'The rent is 8.400 Euro [S1].',
  "The rent is 8'400 euros [S1].",
  'The rent is 8 400 euros [S1].',
  'The rent is 8400 euros [S1].',
  'The rent is 8,400.00 euros [S1].',
  'Sales were 4,2 million euros, up 12% [S2].',
  'It took 5 hours in total [S3].',
  'It took 05 hours, not 0.5 or 05.00 [S4].',
  'It is stated on page 41 of a.pdf [S1].',
])('accepts other ways to write the same number: %s', (answer) => {
  expect(check(answer)).not.toContain('[[unconfirmed]]');
});

test.each([
  'The rent is 84.00 euros [S1].',
  'The rent is 8.4 euros [S1].',
  'Sales of 420 million [S2].',
])('notices a number with a different value: %s', (answer) => {
  expect(check(answer)).toContain('[[unconfirmed]]');
});

test('marks altered quotations', () => {
  expect(check('She said "we will never sell the brand" [S3].')).not.toContain('[[unconfirmed]]');
  expect(check('She said "We will never sell the brand." [S3]')).toBe(
    'She said "We will never sell the brand." [[1]]',
  );
  expect(check('She said “We will soon sell the brand” [S3].')).toContain('[[unconfirmed]]');
  // A single word in quotation marks is a name or an emphasis.
  expect(check('The so called "deal" was discussed [S3].')).not.toContain('[[unconfirmed]]');
});

test('marks statements without a source as interpretation', () => {
  expect(check('The company is doing very well.')).toBe(
    'The company is doing very well. [[interpretation]]',
  );
  expect(check('The rent is monthly [S1]. This seems rather expensive to me.')).toBe(
    'The rent is monthly [[1]]. This seems rather expensive to me. [[interpretation]]',
  );
  expect(check('Profit was 99 million euros in total.')).toContain('[[unconfirmed]]');
});

test('adds a source that the model forgot if its numbers identify it', () => {
  const { text, cited } = checkAnswer(
    'The rent is 8,400 euros, and sales reached 4.2 million euros in 2023.',
    evidence,
  );
  expect(text).toBe(
    'The rent is 8,400 euros, and sales reached 4.2 million euros in 2023. [[1]] [[2]]',
  );
  expect(cited.map(({ tag }) => tag)).toEqual([1, 2]);
  // A year or a small number can be anywhere.
  expect(check('The year 2023 was good for them.')).toContain('[[interpretation]]');
  expect(check('It took them 12 weeks to finish.')).toContain('[[interpretation]]');
  // Two passages have this number.
  const twice = [passage(1, 'It costs 777 euros'), passage(2, 'They paid 777 euros')];
  expect(checkAnswer('It costs exactly 777 euros.', twice).text).toContain('[[interpretation]]');
});

test('accepts a year from another source', () => {
  expect(check('The rent is higher than in 2023 [S1].')).toBe(
    'The rent is higher than in 2023 [[1]].',
  );
  expect(check('The rent is higher than in 2019 [S1].')).toContain('[[unconfirmed]]');
});

test('leaves headings, introductions and list numbers alone', () => {
  const answer = [
    '## Results of 2099',
    'These are the main differences between them:',
    '',
    '1. The rent is monthly [S1]',
    '27. **Sales** grew [S2]',
    '- In short',
  ].join('\n');
  expect(check(answer)).toBe(
    [
      '## Results of 2099',
      'These are the main differences between them:',
      '',
      '1. The rent is monthly [[1]]',
      '27. **Sales** grew [[2]]',
      '- In short',
    ].join('\n'),
  );
});

test('checks the rows of a table as a whole', () => {
  const answer = [
    '| Topic | Value 2023 |',
    '| --- | --- |',
    '| Sales | 4.2 million [S2] |',
    '| Rent | 9,999 [S1] |',
    '| Mood in the company | very good |',
  ].join('\n');
  expect(check(answer)).toBe(
    [
      '| Topic | Value 2023 |',
      '| --- | --- |',
      '| Sales | 4.2 million [[1]] |',
      '| Rent | 9,999 [[2]] [[unconfirmed]] |',
      '| Mood in the company | very good [[interpretation]] |',
    ].join('\n'),
  );
});

test('shows a text that is still being written without marks for problems', () => {
  const show = (answer: string) => checkAnswer(answer, evidence, { isComplete: false });
  expect(show('The rent is 99 [S').text).toBe('The rent is 99');
  expect(show('The rent is 99 [S1').text).toBe('The rent is 99');
  expect(show('The rent is 99 [S1]').text).toBe('The rent is 99 [[1]]');
  expect(show('The rent is 99 [S1]').cited).toHaveLength(1);
  expect(checkAnswer('', evidence)).toEqual({ text: '', cited: [] });
});

test('stores the excerpt and version, which outlast the document', () => {
  const { db, library, add, setPages } = setUpSearch();
  const documentId = add({ name: 'scan.pdf', pages: ['Old text about the rent'] });
  const { conversationId } = db
    .insert(conversations)
    .values({ title: '', scope: { folderIds: [], documentIds: [] } })
    .returning({ conversationId: conversations.id })
    .get();
  const { messageId } = db
    .insert(messages)
    .values({ conversationId, role: 'assistant', content: '', status: 'complete' })
    .returning({ messageId: messages.id })
    .get();
  db.update(segments)
    .set({
      boxes: [
        { start: 0, end: 3, x: 0, y: 0, width: 1, height: 1, confidence: 50 },
        { start: 4, end: 8, x: 0, y: 0, width: 1, height: 1, confidence: 60 },
      ],
    })
    .run();
  const old = passage(1, 'Old text about the rent', {
    chunkId: 1,
    documentId,
    documentName: 'scan.pdf',
    versionNumber: 1,
  });
  const removed = { ...old, documentId: 999, chunkId: 999, tag: 2 };
  saveCitations(db, messageId, [old, removed]);
  const load = () => loadCitations(db, [messageId, 77]).get(messageId);
  const expected = {
    number: 1,
    documentId,
    documentName: 'scan.pdf',
    folderPath: '',
    versionNumber: 1,
    location: old.location,
    excerpt: 'Old text about the rent',
    lowConfidence: true,
    isOutdated: false,
  };
  expect(load()).toEqual([
    expected,
    { ...expected, number: 2, documentId: null, lowConfidence: false },
  ]);

  // The citation still shows the old text, and says that there is a newer one.
  setPages(documentId, ['New text']);
  expect(load()?.[0]).toEqual({ ...expected, isOutdated: true });
  library.remove([documentId]);
  expect(load()?.[0]).toEqual({ ...expected, documentId: null });
});
