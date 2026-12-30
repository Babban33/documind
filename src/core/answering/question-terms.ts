import {
  type ChartKind,
  type ChartRequest,
  type PeriodLength,
  periodLengths,
  type RowFilter,
} from '../../shared/domain/chart-request';
import type { TableColumn } from '../../shared/domain/documents';
import type { TableItem, TableRow } from '../../shared/domain/tables';
import { type Period, readPeriod } from '../analysis/periods';
import { isBlank } from '../analysis/values';

/*
 * A small model finds the right numbers, but it often forgets a condition or a grouping. The result
 * would then be wrong without a sign of it. So code looks for the names and values of the table in
 * the question, and corrects what the model chose.
 */

type Table = Pick<TableItem, 'name' | 'columns'>;

export const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Singular and plural forms count as the same word. */
const stem = (word: string) => (word.length > 3 ? word.replace(/(?:es|s)$/, '') : word);
const stemsOf = (text: string) => wordsOf(text).map(stem);
const toPhrase = (text: string) => ` ${stemsOf(text).join(' ')} `;
/** The words of a column name, without its unit in brackets. */
const nameOf = (name: string) => stemsOf(name.replace(/\([^)]*\)/g, ' '));

/** The values of each text column that the question names, by the position of the column. */
export function findNamedValues(
  question: string,
  { name, columns }: Table,
  rows: TableRow[],
): Map<number, string[]> {
  const asked = toPhrase(question);
  // A word that describes the whole table does not choose some of its rows.
  const general = toPhrase([name, ...columns.map((column) => column.name)].join(' '));
  const found = new Map<number, string[]>();
  for (const [index, { type }] of columns.entries()) {
    if (type !== 'text') continue;
    const named = [...new Set(rows.map(({ cells }) => cells[index]))].filter(
      (value): value is string => {
        if (typeof value !== 'string' || isBlank(value) || readPeriod(value)) return false;
        const phrase = toPhrase(value);
        return phrase.trim().length > 1 && asked.includes(phrase) && !general.includes(phrase);
      },
    );
    // "New York" also contains "York".
    const complete = named.filter(
      (value) =>
        !named.some((other) => other !== value && toPhrase(other).includes(toPhrase(value))),
    );
    if (complete.length > 0) found.set(index, complete);
  }
  return found;
}

const periodText =
  /\b(?:q[1-4][\s/-]*\d{4}|\d{4}[\s/-]*q[1-4]|\d{4}-\d{2}(?:-\d{2})?|\p{L}{3,9}\.?\s+(?:19|20)\d{2}|(?:19|20)\d{2})\b/giu;
/** The question can then mean a range, which code does not understand. */
const rangeWords =
  /\b(?:since|from|between|until|till|before|after|to|through|over|compared?|than|versus|vs)\b/i;

/** The only period that a question names, such as "March 2025". */
export function findNamedPeriod(question: string): string | undefined {
  if (rangeWords.test(question)) return undefined;
  const named = new Set<string>();
  for (const [text] of question.matchAll(periodText)) {
    // "In 2025" is not the name of a month.
    const period = readPeriod(text) ? text : (/\d{4}$/.exec(text)?.[0] ?? '');
    if (readPeriod(period)) named.add(period);
  }
  return named.size === 1 ? [...named][0] : undefined;
}

/** A small model often takes such a question for a simple one, and would then calculate itself. */
export const asksForCalculation = (question: string) =>
  /\b(?:average|mean|total|sum|highest|lowest|largest|smallest|maximum|minimum|how (?:many|much)|per (?:month|quarter|year)|durchschnitt\p{L}*|summe|insgesamt|wie viele?)\b/iu.test(
    question,
  );

const groupingWords = new Set(
  'each every per by je jede jeden jeder jedes pro nach chaque par cada por'.split(' '),
);
const lengthWords: Record<string, PeriodLength> = {
  month: 'month',
  monthly: 'month',
  quarter: 'quarter',
  quarterly: 'quarter',
  year: 'year',
  yearly: 'year',
  annual: 'year',
};

/** What the question wants to see separately, such as "for each building" or "per month". */
export function findGroupings(
  question: string,
  { columns }: Table,
  periodColumn: number | undefined,
): { columns: number[]; length: PeriodLength | null } {
  const words = stemsOf(question);
  const found = new Set<number>();
  let length: PeriodLength | null = null;
  for (const [at, word] of words.entries()) {
    const isGroup = groupingWords.has(words[at - 1] ?? '');
    const named = isGroup
      ? columns.findIndex(({ name, type }) => type !== 'number' && nameOf(name).includes(word))
      : -1;
    if (named >= 0) found.add(named);
    const asked =
      isGroup || word.endsWith('ly') || word === 'annual' ? lengthWords[word] : undefined;
    if (asked && periodColumn !== undefined) {
      length = asked;
      if (named < 0) found.add(periodColumn);
    }
  }
  return { columns: [...found], length };
}

/** Whether the question contains the whole name of a column. */
export function namesColumn(question: string, { name }: Pick<TableColumn, 'name'>): boolean {
  const asked = stemsOf(question);
  const words = nameOf(name);
  return words.length > 0 && words.every((word) => asked.includes(word));
}

/** The number columns whose names have words in common with the question, best first. */
function findNamedNumbers(question: string, { columns }: Table): number[] {
  const asked = new Set(stemsOf(question));
  return columns
    .map(({ name, type }, index) => ({
      index,
      common: type === 'number' ? nameOf(name).filter((word) => asked.has(word)).length : 0,
    }))
    .filter(({ common }) => common > 0)
    .sort((a, b) => b.common - a.common)
    .map(({ index }) => index);
}

const lengthOrder: Period['kind'][] = ['day', ...periodLengths];

/** The kind of period in each column whose cells name one. */
function findPeriodKinds({ columns }: Table, rows: TableRow[]): Map<number, Period['kind']> {
  const kinds = new Map<number, Period['kind']>();
  for (const [index, { type }] of columns.entries()) {
    if (type === 'boolean') continue;
    const first = rows.map(({ cells }) => cells[index] ?? null).find((cell) => !isBlank(cell));
    const kind = readPeriod(first ?? null)?.kind;
    // Dates are more exact than a column with years next to them.
    if (kind && (type !== 'number' || kind === 'year')) kinds.set(index, kind);
  }
  return kinds;
}

/** Words that say what to do and not what about. */
const commonWords = new Set(
  stemsOf(
    `all and are average bar bars calculate chart charts compare count curve develop developed
    development did distribution draw each every for from give graph greatest had has have high
    highest how largest least line lines long low lowest made make many maximum mean minimum much
    difference differences document documents excel figure figures file files folder
    number numbers one over overall per pie plot point points please relation share shares show
    single smallest spreadsheet spreadsheets sum table tables than that the their them there these this those time total totals
    value values was were what when where which who will with would`,
  ),
);

/**
 * Whether the names and values of the table explain every word of a question. The revenue "of the
 * tower" is not in a table that knows no tower, even if it has a column with revenue.
 */
export function isUnderstood(question: string, table: Table, rows: TableRow[]): boolean {
  const { name, columns } = table;
  const known = new Set(
    stemsOf(
      [
        name,
        ...columns.map((column) => column.name),
        ...[...findNamedValues(question, table, rows).values()].flat(),
        findNamedPeriod(question) ?? '',
      ].join(' '),
    ),
  );
  return stemsOf(question).every(
    (word) => word.length < 3 || commonWords.has(word) || known.has(word) || word in lengthWords,
  );
}

export interface Choice {
  chart: ChartKind | 'number';
  request: ChartRequest;
  /** The model found no column with the numbers. It is wrong if the question names one. */
  lacksValue?: boolean;
}

/** Corrects what the model chose with everything that the question says in clear words. */
export function completeChoice(
  question: string,
  table: Table,
  rows: TableRow[],
  { chart, request, lacksValue = false }: Choice,
): Choice | undefined {
  const { columns } = table;
  const kinds = findPeriodKinds(table, rows);
  const [periodColumn] = kinds.keys();
  const groupings = findGroupings(question, table, periodColumn);
  const numbers = findNamedNumbers(question, table);
  const period = findNamedPeriod(question);
  const wanted = period === undefined ? undefined : readPeriod(period);
  /** Such as the column "2024" of a table with one column for each year. */
  const periodValue = columns.findIndex(({ name, type }) => {
    const own = type === 'number' ? readPeriod(name) : undefined;
    return own !== undefined && own.kind === wanted?.kind && own.order === wanted.order;
  });
  let { labels, split, values, filters } = request;
  let { calculation } = request;

  if (lacksValue && !isUnderstood(question, table, rows)) return undefined;
  if (values.length === 0 && (calculation !== 'count' || lacksValue)) {
    // The rows themselves have no sum or average, so the question is about a column.
    if (numbers[0] !== undefined) values = [numbers[0]];
    else if (calculation === 'sum') calculation = 'count';
    else return undefined;
  }
  if (values.length > 0 && calculation === 'count') {
    // "How many lamps were sold" asks for the numbers in a column, not for how many there are.
    calculation = 'sum';
  }

  if (chart === 'scatter') {
    const [value = numbers[0]] = values;
    const isNumber = typeof labels === 'number' && columns[labels]?.type === 'number';
    if (!isNumber || labels === value) labels = numbers.find((index) => index !== value) ?? null;
    if (value !== undefined) values = [value];
  } else {
    // Names and dates divide a result. The numbers themselves do not.
    if (typeof labels === 'number' && values.includes(labels)) labels = null;
    const groups = groupings.columns;
    if (groups.length > 0 && labels !== 'columns' && chart !== 'histogram') {
      // Time always runs along the axis.
      const time = groups.find((index) => kinds.has(index));
      const isUseful = typeof labels === 'number' && groups.includes(labels);
      if (time !== undefined) labels = time;
      else if (!isUseful) labels = groups[0] ?? null;
    }
    const second = groups.find((index) => index !== labels);
    if (second !== undefined && chart !== 'pie' && chart !== 'histogram') split = second;
  }

  if (period !== undefined && wanted) {
    if (periodValue >= 0) {
      values = [periodValue];
      if (calculation === 'count') calculation = 'sum';
      if (labels === 'columns') labels = null;
    }
    // A condition of the model can only repeat this one.
    const said = stemsOf(period);
    filters = filters.filter(({ value }) => !stemsOf(value).every((word) => said.includes(word)));
    const longest = lengthOrder.indexOf(wanted.kind);
    const place = [...kinds].find(([, kind]) => lengthOrder.slice(0, longest + 1).includes(kind));
    if (periodValue < 0 && place) {
      const [index] = place;
      filters = filters.filter((filter) => filter.column !== index);
      filters.push({ column: index, operator: 'is', value: period });
    }
  }

  const named = findNamedValues(question, table, rows);
  const added: RowFilter[] = [];
  for (const [column, [value = '', ...others]] of named) {
    if (groupings.columns.includes(column)) continue;
    // The model sometimes repeats the name as a condition of a column that does not contain it.
    const said = stemsOf([value, ...others].join(' '));
    filters = filters.filter(
      (filter) =>
        filter.column !== column && !stemsOf(filter.value).every((word) => said.includes(word)),
    );
    if (others.length > 0) {
      // Several names are compared with each other.
      if (labels === null) labels = column;
      else if (labels !== column && split === null && chart !== 'pie') split = column;
      continue;
    }
    added.push({ column, operator: 'is', value });
    // A single value needs no bar of its own.
    if (labels === column) labels = null;
    if (split === column) split = null;
  }

  const length = typeof labels === 'number' && kinds.has(labels) ? groupings.length : null;
  return {
    // One result for each name is a chart, whatever the model calls it.
    chart: chart === 'number' && labels !== null ? 'bar' : chart,
    request: {
      ...request,
      labels,
      split: split === labels ? null : split,
      values,
      calculation,
      filters: [...filters.filter((filter) => canCompare(filter, table)), ...added],
      period: length ?? request.period,
    },
  };
}

/** Whether a condition of the model makes sense for its column. */
const canCompare = ({ column, operator, value }: RowFilter, { columns }: Table) =>
  columns[column]?.type !== 'number' || (operator !== 'contains' && /\d/.test(value));
