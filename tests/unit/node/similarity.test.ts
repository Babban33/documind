import { expect, test } from 'vitest';
import {
  findCommonPassages,
  fingerprintOf,
  measureOverlap,
  shortestPassage,
} from '../../../src/core/insights/similarity';
import {
  commonTerms,
  describeGroup,
  groupBySubject,
  relatedFrom,
  similarityOf,
  type TermVector,
  weigh,
} from '../../../src/core/insights/topics';
import { findTerms, readWords } from '../../../src/core/insights/words';

/** Different words that no other text has. */
const words = (count: number, name = 'word') =>
  Array.from({ length: count }, (_, index) => `${name}${index}`).join(' ');

test('reads words with their places, without case and punctuation', () => {
  const text = 'The Rent is “due”: 5 days.';
  const list = readWords([text, 'the rent']);
  expect(
    list.starts.map((start, index) => text.slice(start, list.ends[index])).slice(0, 6),
  ).toEqual(['The', 'Rent', 'is', 'due', '5', 'days']);
  expect(list.texts).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
  expect(list.hashes.slice(6)).toEqual(list.hashes.slice(0, 2));
  // Every character counts where a language has no spaces.
  expect(readWords(['合同于三月结束']).hashes).toHaveLength(7);
  // A number is one word. Different amounts have no part in common.
  const [amount, other] = [readWords(['€1,150']), readWords(['€1,200'])];
  expect(amount.hashes).toHaveLength(1);
  expect(amount.hashes).not.toEqual(other.hashes);
});

test('texts with a common passage always share a fingerprint, wherever it is', () => {
  const passage = words(shortestPassage, 'shared');
  for (let offset = 0; offset < 20; offset += 1) {
    const first = fingerprintOf(readWords([`${words(offset, 'a')} ${passage} ${words(30, 'b')}`]));
    const second = fingerprintOf(readWords([`${words(17, 'c')} ${passage} ${words(offset, 'd')}`]));
    expect([...first].some((hash) => second.has(hash))).toBe(true);
  }
  const [first, second] = [words(3000, 'a'), words(3000, 'b')].map((text) =>
    fingerprintOf(readWords([text])),
  );
  expect([...(first ?? [])].filter((hash) => second?.has(hash))).toEqual([]);
  expect(first?.size).toBeLessThan(1000);
});

test('finds common passages even if their layout differs', () => {
  const passage = words(20, 'Shared');
  const first = readWords([`${words(5, 'a')}\n${passage}. ${words(5, 'b')}`]);
  const second = readWords([`${words(9, 'c')} ${passage.toLowerCase().replaceAll(' ', '\n')}`]);
  expect(findCommonPassages(first, second)).toEqual([{ first: 5, second: 9, length: 20 }]);
  expect(measureOverlap(first, second)).toEqual({
    words: 20,
    firstShare: 20 / 30,
    secondShare: 20 / 29,
  });
});

test('short phrases and empty texts have nothing in common', () => {
  const phrase = words(shortestPassage - 1, 'x');
  const first = readWords([`${words(30, 'a')} ${phrase}`]);
  const second = readWords([`${phrase} ${words(30, 'b')}`]);
  expect(findCommonPassages(first, second)).toEqual([]);
  const none = { words: 0, firstShare: 0, secondShare: 0 };
  expect(measureOverlap(first, second)).toEqual(none);
  expect(measureOverlap(readWords(['']), second)).toEqual(none);
  expect(fingerprintOf(readWords(['one two'])).size).toBe(0);
});

test('one small change in a long text leaves almost everything in common', () => {
  const text = words(1000);
  const changed = text.replace('word500 ', 'new ');
  const { firstShare, secondShare } = measureOverlap(readWords([text]), readWords([changed]));
  expect(firstShare).toBeCloseTo(0.999, 5);
  expect(secondShare).toBeCloseTo(0.999, 5);
});

test('compares long and repetitive texts in a short time', () => {
  const repetitive = readWords(['same words again and again '.repeat(8000)]);
  const long = readWords([words(200_000)]);
  const start = performance.now();
  expect(measureOverlap(repetitive, repetitive).firstShare).toBeGreaterThan(0.99);
  expect(measureOverlap(long, long).words).toBe(200_000);
  expect(performance.now() - start).toBeLessThan(5000);
});

test('finds the words that say what a text is about', () => {
  const terms = findTerms(
    ['The wind turbine has a gearbox. Wind turbines need oil.', 'The Turbine and its gearboxes'],
    10,
  );
  expect(terms.map(({ key, count }) => [key, count])).toEqual([
    ['turbine', 3],
    ['gearbox', 2],
    ['wind', 2],
    ['wind turbine', 2],
    ['need', 1],
    ['oil', 1],
    ['need oil', 1],
    ['turbine need', 1],
  ]);
  expect(
    findTerms(['Und der Mieter zahlt die Miete für das Büro'], 10).map(({ label }) => label),
  ).toEqual(['Büro', 'Miete', 'Mieter', 'zahlt', 'Mieter zahlt']);
});

const samples: Record<string, string> = {
  'turbine-a':
    'Commissioning report for wind turbine WT-01 at the Kestrel wind farm. The gearbox oil temperature stayed below 65 degrees. Blade pitch control was tested at three wind speeds. The generator delivered 2.1 MW during the trial. The gearbox showed no vibration. The next inspection of the turbine is planned in spring.',
  'turbine-b':
    'Maintenance plan for the turbines of the Harrow wind farm. Technicians check the gearbox, the blades and the generator twice each year. Oil of the gearbox is replaced every 24 months. Worn blades are repaired on site by a rope team.',
  'turbine-c':
    'Noise measurement near the wind farm. Residents complained about the sound of the rotor at night. The turbine operates at reduced speed after 22:00.',
  'lease-lyon':
    'Lease agreement for the warehouse in Lyon. The tenant pays a monthly rent of 8,400 euros. The landlord is responsible for the repair of the roof. The lease ends on 31 December 2027. The tenant can terminate the lease with six months notice. The deposit equals three monthly rents.',
  'lease-porto':
    'Rental contract between the landlord Casa Azul and the tenant. The rent for the office in Porto is 3,100 euros per month and rises with the consumer price index. The tenant pays a deposit. Subletting needs the consent of the landlord.',
  'sales-2023':
    'Annual results 2023. Revenue grew by 12 percent to 4.2 million euros. The operating margin fell because energy prices increased. Sales in Spain doubled.',
  'sales-2024':
    'Annual results 2024. Revenue reached 4.9 million euros. The margin recovered to 14 percent. Sales in Portugal and Spain contributed most of the growth.',
  recipe:
    'Tomato soup. Fry onions and garlic in olive oil. Add tomatoes, basil and vegetable stock and cook the soup for twenty minutes.',
  poem: 'The moon climbs over silent hills and paints the river silver. An owl calls once and the forest answers.',
};

function vectorsOf(texts: string[]): TermVector[] {
  const terms = texts.map((text) =>
    findTerms([text], 150).map(({ key: term, count }) => ({ term, count })),
  );
  const users = new Map<string, number>();
  for (const { term } of terms.flat()) users.set(term, (users.get(term) ?? 0) + 1);
  return terms.map((list) => weigh(list, (term) => users.get(term) ?? 1, texts.length));
}

test('groups documents by subject and names what they have in common', async () => {
  const names = Object.keys(samples);
  const vectors = vectorsOf(Object.values(samples));
  const groups = await groupBySubject(vectors);
  expect(groups.map((group) => group.map((index) => names[index]))).toEqual([
    ['turbine-a', 'turbine-b', 'turbine-c'],
    ['lease-lyon', 'lease-porto'],
    ['sales-2023', 'sales-2024'],
    ['recipe'],
    ['poem'],
  ]);
  const describe = (group: number[] = []) =>
    describeGroup(
      group.map((index) => vectors[index] ?? new Map()),
      3,
    );
  expect(describe(groups[0])).toContain('wind farm');
  expect(describe(groups[1])).toEqual(expect.arrayContaining(['landlord', 'rent']));

  const [a, b, , lyon] = vectors;
  if (!a || !b || !lyon) throw new Error('A sample is missing');
  expect(similarityOf(a, b)).toBeGreaterThan(relatedFrom);
  expect(similarityOf(a, b)).toBe(similarityOf(b, a));
  expect(similarityOf(a, lyon)).toBeLessThan(relatedFrom);
  expect(similarityOf(a, a)).toBeCloseTo(1);
  expect(commonTerms(a, b, 2)).toContain('gearbox');
});

test('groups more documents than are compared with each other', async () => {
  const texts = Array.from({ length: 1800 }, (_, index) => {
    const subject = index % 3;
    return `${words(6, `subject${'abc'[subject] ?? ''}x`).replace(/\d/g, (digit) => 'klmnopqrst'[Number(digit)] ?? '')} text`;
  });
  const groups = await groupBySubject(vectorsOf(texts));
  expect(groups.map(({ length }) => length)).toEqual([600, 600, 600]);
  expect(new Set(groups.flat()).size).toBe(1800);
  for (const group of groups) expect(new Set(group.map((index) => index % 3)).size).toBe(1);
});

test('an empty library has no groups', async () => {
  expect(await groupBySubject([])).toEqual([]);
  expect(await groupBySubject([new Map(), new Map()])).toEqual([[0], [1]]);
});
