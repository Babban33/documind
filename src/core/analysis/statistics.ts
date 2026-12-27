import type { Trend } from '../../shared/domain/tables';

/** Digits that a number keeps after a division. More would only show rounding errors. */
const precision = 12;
export const round = (value: number) => Number(value.toPrecision(precision));

const decimalsOf = (value: number) => {
  const [digits = '', exponent = '0'] = String(value).split('e');
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent));
};

/** Adds numbers without the rounding errors that make 0.1 + 0.2 more than 0.3. */
export function sum(values: Iterable<number>): number {
  let total = 0;
  let lost = 0;
  let decimals = 0;
  for (const value of values) {
    const next = total + value;
    lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
    decimals = Math.max(decimals, decimalsOf(value));
  }
  const result = total + lost;
  // A sum cannot have more decimal places than the numbers in it.
  return decimals <= precision ? Number(result.toFixed(decimals)) : result;
}

export const average = (values: number[]) => round(sum(values) / values.length);

export function median(values: number[]): number {
  const sorted = Float64Array.from(values).sort();
  const middle = sorted.length >> 1;
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : round(((sorted[middle - 1] ?? 0) + upper) / 2);
}

/** Standard deviation of a sample. */
export function deviation(values: number[]): number | null {
  if (values.length < 2) return null;
  let mean = 0;
  let squares = 0;
  for (const [index, value] of values.entries()) {
    const distance = value - mean;
    mean += distance / (index + 1);
    squares += distance * (value - mean);
  }
  return round(Math.sqrt(squares / (values.length - 1)));
}

/** Change in percent. It has no meaning if the first value is zero or negative. */
export const growth = (from: number, to: number) =>
  from > 0 ? round(((to - from) / from) * 100) : null;

/** Below this, a straight line describes the values too badly to name a direction. */
const clearFit = 0.5;

/** Describes how the values develop. There must be at least two, with a position in time each. */
export function describeTrend(
  values: number[],
  positions: number[],
): Pick<Trend, 'change' | 'growth' | 'averageGrowth' | 'line'> {
  const first = values[0] ?? 0;
  const last = values.at(-1) ?? 0;
  const steps = (positions.at(-1) ?? 0) - (positions[0] ?? 0);
  return {
    change: sum([last, -first]),
    growth: growth(first, last),
    averageGrowth:
      first > 0 && last > 0 && steps > 0 ? round(((last / first) ** (1 / steps) - 1) * 100) : null,
    line: values.length < 3 ? null : fitLine(values, positions),
  };
}

function fitLine(values: number[], positions: number[]): NonNullable<Trend['line']> {
  const center = sum(positions) / positions.length;
  const mean = sum(values) / values.length;
  let products = 0;
  let distances = 0;
  let squares = 0;
  for (const [index, value] of values.entries()) {
    const distance = (positions[index] ?? 0) - center;
    products += distance * (value - mean);
    distances += distance ** 2;
    squares += (value - mean) ** 2;
  }
  const slope = round(products / distances);
  const fit = squares === 0 ? 1 : Math.min(1, round(products ** 2 / (distances * squares)));
  const isClear = fit >= clearFit && slope !== 0;
  return { slope, fit, direction: !isClear ? 'unclear' : slope > 0 ? 'rising' : 'falling' };
}
