import type { PeriodLength } from '../../shared/domain/chart-request';
import type { CellValue } from '../../shared/domain/documents';

export interface Period {
  /** Sorts periods in time. */
  order: number;
  label: string;
  /** Periods of different kinds cannot be compared. */
  kind: 'day' | 'month' | 'quarter' | 'year' | 'month of year' | 'quarter of year';
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const fullMonths = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

function monthNumber(name: string): number | undefined {
  const text = name.toLowerCase().replace(/\.$/, '');
  const index = fullMonths.indexOf(text) >= 0 ? fullMonths.indexOf(text) : months.indexOf(text);
  if (index >= 0) return index;
  return text === 'sept' ? 8 : undefined;
}

const isYear = (year: number) => Number.isInteger(year) && year >= 1900 && year <= 2100;
const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text));

/** Reads names of periods such as "2025", "FY 2025", "Q1 2025", "Mar 2025" or "March". */
export function readPeriod(value: CellValue): Period | undefined {
  if (value === null || typeof value === 'boolean') return undefined;
  const label = String(value).trim();

  const day = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(label);
  if (day) {
    const [, year, month, date] = day.map(Number);
    const order = Date.UTC(year ?? 0, (month ?? 1) - 1, date) / 86_400_000;
    return { order, label: label.slice(0, 10), kind: 'day' };
  }
  const isoMonth = /^(\d{4})-(\d{2})$/.exec(label);
  if (isoMonth) {
    const month = Number(isoMonth[2]);
    if (month < 1 || month > 12) return undefined;
    return { order: Number(isoMonth[1]) * 12 + month - 1, label, kind: 'month' };
  }
  const year = /^(?:FY\s?)?(\d{4})$/i.exec(label)?.[1];
  if (year) {
    return isYear(Number(year)) ? { order: Number(year), label, kind: 'year' } : undefined;
  }

  const quarter =
    /^Q([1-4])(?:[\s/-]*(\d{4}|'?\d{2}))?$/i.exec(label) ?? /^(\d{4})[\s/-]*Q([1-4])$/i.exec(label);
  if (quarter) {
    const [, first = '', second] = quarter;
    const isYearFirst = first.length === 4;
    const number = Number(isYearFirst ? second : first) - 1;
    const yearText = isYearFirst ? first : second?.replace("'", '');
    if (yearText === undefined) return { order: number, label, kind: 'quarter of year' };
    return { order: fullYear(yearText) * 4 + number, label, kind: 'quarter' };
  }

  // "Mar 25" could be a day, but "Mar-25" and "Mar '25" are always a year.
  const named = /^(\p{L}+\.?)(?:[\s/-]*(\d{4})|(?:-|\s?')(\d{2}))?$/u.exec(label);
  const month = named?.[1] === undefined ? undefined : monthNumber(named[1]);
  if (month === undefined) return undefined;
  const yearText = named?.[2] ?? named?.[3];
  if (yearText === undefined) return { order: month, label, kind: 'month of year' };
  return { order: fullYear(yearText) * 12 + month, label, kind: 'month' };
}

/** Reads a list of periods. All of them must be of the same kind. */
export function readPeriods(values: CellValue[]): Period[] | undefined {
  const periods: Period[] = [];
  for (const value of values) {
    const period = readPeriod(value);
    if (!period || (periods[0] && periods[0].kind !== period.kind)) return undefined;
    periods.push(period);
  }
  return periods;
}

/** With more points than this, a longer period is easier to understand. */
const comfortablePoints = 36;

const monthNames = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Joins days to months, and months to years, if there are very many of them. */
export function choosePeriods(periods: Period[]): Period[] {
  if (periods[0]?.kind !== 'day') return periods;
  const count = (list: Period[]) => new Set(list.map(({ order }) => order)).size;
  if (count(periods) <= comfortablePoints) return periods;

  const byMonth = joinPeriods(periods, 'month');
  return count(byMonth) <= comfortablePoints ? byMonth : joinPeriods(periods, 'year');
}

const monthsIn = { month: 1, quarter: 3, year: 12 };

/** Joins shorter periods to longer ones. Periods that are not shorter stay as they are. */
export function joinPeriods(periods: Period[], length: PeriodLength): Period[] {
  return periods.map((period) => {
    const { kind, order } = period;
    let month: number;
    if (kind === 'day') {
      const date = new Date(order * 86_400_000);
      month = date.getUTCFullYear() * 12 + date.getUTCMonth();
    } else if ((kind === 'month' || kind === 'quarter') && monthsIn[kind] < monthsIn[length]) {
      month = order * monthsIn[kind];
    } else {
      return period;
    }
    const joined = Math.floor(month / monthsIn[length]);
    const year = Math.floor(month / 12);
    const label = {
      month: () => monthNames.format(Date.UTC(year, month % 12)),
      quarter: () => `Q${(joined % 4) + 1} ${year}`,
      year: () => String(year),
    }[length]();
    return { order: joined, label, kind: length };
  });
}
