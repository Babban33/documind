import { expect, test } from 'vitest';
import { choosePeriods, readPeriod, readPeriods } from '../../../src/core/analysis/periods';
import {
  average,
  describeTrend,
  deviation,
  growth,
  median,
  sum,
} from '../../../src/core/analysis/statistics';

test('adds without rounding errors', () => {
  expect(sum([0.1, 0.2])).toBe(0.3);
  expect(sum([1.1, 2.2, 3.3, -6.6])).toBe(0);
  expect(sum([1e16, 1, -1e16])).toBe(1);
  expect(sum(Array.from({ length: 1000 }, () => 0.01))).toBe(10);
  expect(sum([])).toBe(0);
  expect(sum([1e-7, 2e-7])).toBe(3e-7);
});

test('calculates averages and spread', () => {
  // A well-known example with a population deviation of 2.
  const values = [2, 4, 4, 4, 5, 5, 7, 9];
  expect(average(values)).toBe(5);
  expect(median(values)).toBe(4.5);
  expect(deviation(values)).toBeCloseTo(Math.sqrt(32 / 7), 10);
  expect(median([10, 9, 100])).toBe(10);
  expect(average([1, 2, 2])).toBe(1.66666666667);
  expect(deviation([7])).toBeNull();
});

test('calculates growth only where it has a meaning', () => {
  expect(growth(200, 250)).toBe(25);
  expect(growth(200, 100)).toBe(-50);
  expect(growth(0, 100)).toBeNull();
  expect(growth(-50, 100)).toBeNull();
});

test('describes how values develop', () => {
  expect(describeTrend([100, 121], [2023, 2025])).toEqual({
    change: 21,
    growth: 21,
    // Two years lie between the values.
    averageGrowth: 10,
    line: null,
  });
  expect(describeTrend([1, 3, 5, 7], [0, 1, 2, 3]).line).toEqual({
    slope: 2,
    fit: 1,
    direction: 'rising',
  });
  // A missing period must not make the line steeper.
  expect(describeTrend([10, 8, 2], [0, 1, 4]).line).toMatchObject({ slope: -2, fit: 1 });
  expect(describeTrend([5, 9, 1, 8, 5], [0, 1, 2, 3, 4]).line?.direction).toBe('unclear');
  expect(describeTrend([5, 5, 5], [0, 1, 2]).line).toMatchObject({
    slope: 0,
    direction: 'unclear',
  });
});

test.each([
  ['2025', 'year', 2025],
  ['FY 2025', 'year', 2025],
  ['Q3 2025', 'quarter', 2025 * 4 + 2],
  ['2025-Q3', 'quarter', 2025 * 4 + 2],
  ['Q3', 'quarter of year', 2],
  ['Mar 2025', 'month', 2025 * 12 + 2],
  ['March 2025', 'month', 2025 * 12 + 2],
  ['Mar-25', 'month', 2025 * 12 + 2],
  ['2025-03', 'month', 2025 * 12 + 2],
  ['Sept.', 'month of year', 8],
  ['1970-01-02', 'day', 1],
])('reads the period %s', (text, kind, order) => {
  expect(readPeriod(text)).toEqual({ label: text, kind, order });
});

test.each(['', 'North', '1200', '2025-13', 'Q5', 'Mar 25', 'Mark 2025'])(
  'does not take %j for a period',
  (text) => {
    expect(readPeriod(text)).toBeUndefined();
  },
);

test('does not mix kinds of periods', () => {
  expect(readPeriods([2024, 2025])).toHaveLength(2);
  expect(readPeriods(['2024', 'Q1 2025'])).toBeUndefined();
});

test('joins many days to months, and many months to years', () => {
  const days = (count: number, step: number) =>
    Array.from({ length: count }, (_, index) => {
      const date = new Date(Date.UTC(2020, 0, 1 + index * step)).toISOString().slice(0, 10);
      return readPeriod(date) ?? { order: 0, label: '', kind: 'day' as const };
    });
  expect(choosePeriods(days(30, 1))[1]?.label).toBe('2020-01-02');
  expect(choosePeriods(days(60, 1))[40]).toEqual({
    order: 2020 * 12 + 1,
    label: 'Feb 2020',
    kind: 'month',
  });
  expect(choosePeriods(days(60, 30)).at(-1)?.label).toBe('2024');
});
