import type { ChartData } from '../../shared/domain/chart';
import {
  type CalculatedChart,
  type Calculation,
  calculationNames,
  type ChartRequest,
  operatorNames,
  type PeriodLength,
  periodLengths,
  type RowFilter,
} from '../../shared/domain/chart-request';
import type { CellValue, TableColumn } from '../../shared/domain/documents';
import { isIdentifier, type TableItem, type TableRow } from '../../shared/domain/tables';
import { AppError } from '../../shared/errors';
import { formatNumber, formatValue } from '../../shared/format';
import { choosePeriods, joinPeriods, type Period, readPeriod, readPeriods } from './periods';
import { average, round, sum } from './statistics';
import { isBlank } from './values';

const mostSeries = 8;
const mostPointSeries = 3;
const mostBars = 30;
const mostPoints = 400;
const mostMarks = 5000;
const mostBins = 30;
const noName = 'No name';

type Table = Pick<TableItem, 'columns'>;

/** Adding percentages or numbers that name something makes no sense. */
export const canAdd = (column: TableColumn) => column.unit !== '%' && !isIdentifier(column);

/** Keeps the rows that match every filter. */
export function applyFilters(rows: TableRow[], filters: RowFilter[], table: Table): TableRow[] {
  const tests = filters.map(({ column: index, operator, value }) => {
    const column = table.columns[index];
    if (!column) throw new AppError('INVALID_REQUEST');
    const wanted = value.trim().toLowerCase();
    const isNumber = column.type === 'number';
    // People write numbers with units and separators.
    const amount = Number(wanted.replace(/[^\d.eE+-]/g, ''));
    if (isNumber && operator !== 'contains' && (wanted === '' || Number.isNaN(amount))) {
      throw new AppError('FILTER_NOT_A_NUMBER');
    }
    const wantedPeriod = isNumber ? undefined : readPeriod(value.trim());
    return ({ cells }: TableRow) => {
      const cell = cells[index];
      const order = wantedPeriod && comparePeriods(cell ?? null, wantedPeriod);
      if (order !== undefined && operator !== 'contains') {
        if (operator === 'is' || operator === 'isNot') return (order === 0) === (operator === 'is');
        return operator === 'atLeast' ? order >= 0 : order <= 0;
      }
      const text = formatPlain(cell).toLowerCase();
      if (operator === 'contains') return text.includes(wanted);
      const isSame = isNumber && typeof cell === 'number' ? cell === amount : text === wanted;
      if (operator === 'is') return isSame;
      if (operator === 'isNot') return !isSame;
      if (isBlank(cell)) return false;
      if (isNumber) {
        if (typeof cell !== 'number') return false;
        return operator === 'atLeast' ? cell >= amount : cell <= amount;
      }
      // The end of "2025-03" is the end of the month, so compare only as much as was written.
      return operator === 'atLeast' ? text >= wanted : text.slice(0, wanted.length) <= wanted;
    };
  });
  return rows.filter((row) => tests.every((test) => test(row)));
}

/** Compares a date with a period such as "March 2025". Every day of the month is equal to it. */
function comparePeriods(cell: CellValue, wanted: Period): number | undefined {
  const period = readPeriod(cell);
  if (!period) return undefined;
  const [joined = period] = isPeriodLength(wanted.kind)
    ? joinPeriods([period], wanted.kind)
    : [period];
  return joined.kind === wanted.kind ? joined.order - wanted.order : undefined;
}

const isPeriodLength = (kind: string): kind is PeriodLength =>
  periodLengths.some((length) => length === kind);

const formatPlain = (cell: CellValue | undefined) =>
  cell === null || cell === undefined ? '' : String(cell).trim();

/** Combines numbers. Returns null if there are none, so that a gap never looks like a zero. */
export function combine(values: number[], calculation: Calculation): number | null {
  if (calculation === 'count') return values.length;
  const [first] = values;
  if (first === undefined) return null;
  switch (calculation) {
    case 'sum':
      return sum(values);
    case 'average':
      return average(values);
    case 'minimum':
      return values.reduce((lowest, value) => Math.min(lowest, value), first);
    case 'maximum':
      return values.reduce((highest, value) => Math.max(highest, value), first);
  }
}

export interface ValueRequest {
  /** The column with the numbers. Null counts rows. */
  column: number | null;
  calculation: Calculation;
  filters: RowFilter[];
}

export interface CalculatedValue {
  value: number;
  calculation: Calculation;
  rowCount: number;
  /** The first row that holds the lowest or highest value. */
  row?: TableRow;
}

export function calculateValue(
  table: Table,
  allRows: TableRow[],
  { column: index, calculation: wanted, filters }: ValueRequest,
): CalculatedValue {
  const rows = applyFilters(allRows, filters, table);
  if (index === null) return { value: rows.length, calculation: 'count', rowCount: rows.length };
  if (rows.length === 0) throw new AppError('CHART_NO_ROWS');
  const column = requireNumbers(table.columns[index]);
  const calculation = wanted === 'sum' && !canAdd(column) ? 'average' : wanted;
  const value = combine(numbersIn(rows, index), calculation);
  if (value === null) throw new AppError('CHART_NO_NUMBERS');
  const isExtreme = calculation === 'minimum' || calculation === 'maximum';
  const row = isExtreme ? rows.find(({ cells }) => cells[index] === value) : undefined;
  return { value, calculation, rowCount: rows.length, ...(row ? { row } : {}) };
}

/** Calculates a chart from the rows of a table. Every value comes from these rows. */
export function calculateChart(
  table: Table,
  allRows: TableRow[],
  request: ChartRequest,
): CalculatedChart {
  const rows = applyFilters(allRows, request.filters, table);
  if (rows.length === 0) throw new AppError('CHART_NO_ROWS');
  const columns = request.values.map((index) => requireNumbers(table.columns[index]));
  const unit = commonUnit(columns);
  const notes: string[] = [];
  const base = { rowCount: rows.length, notes, ...(unit === undefined ? {} : { unit }) };

  if (request.kind === 'histogram') {
    const [column] = columns;
    const [index = 0] = request.values;
    if (!column) throw new AppError('CHART_NO_NUMBERS');
    const values = rows.map(({ cells }) => cells[index]).filter((cell) => typeof cell === 'number');
    if (values.length === 0) throw new AppError('CHART_NO_NUMBERS');
    return {
      ...base,
      title: withFilters(`Distribution of ${column.name}`, request, table),
      xLabel: withUnit(column.name, unit),
      yLabel: 'Number of rows',
      data: { kind: 'histogram', bins: toBins(values) },
    };
  }
  if (request.kind === 'scatter') return { ...base, ...scatter(table, rows, request, notes) };

  const calculation = chooseCalculation(request, columns, notes);
  const { labels, series, xLabel } =
    request.labels === 'columns'
      ? groupByColumns(table, rows, { ...request, calculation }, notes)
      : groupByRows(table, rows, { ...request, calculation }, notes);
  if (labels.length === 0 || series.every(({ values }) => values.every((v) => v === null))) {
    throw new AppError('CHART_NO_NUMBERS');
  }
  const what = describeValues(columns, request, calculation);
  const labelName = typeof request.labels === 'number' ? table.columns[request.labels]?.name : '';
  // A joined period has an ordinary word as its name.
  const by = labelName ? ` by ${xLabel === labelName ? labelName : xLabel?.toLowerCase()}` : '';
  const splitName = request.split === null ? undefined : table.columns[request.split]?.name;
  const split = splitName === undefined ? '' : `${by === '' ? ' by' : ' and'} ${splitName}`;
  const chart = {
    ...base,
    title: withFilters(`${what}${by}${split}`, request, table),
    ...(xLabel === undefined ? {} : { xLabel }),
    yLabel: calculation === 'count' ? 'Number of rows' : withUnit(valueName(columns), unit),
  };
  if (calculation === 'count') delete chart.unit;
  if (request.kind === 'pie') {
    return { ...chart, data: toPie(labels, series, calculation, notes) };
  }
  if (request.kind !== 'bar' && labels.length < 2) throw new AppError('NOT_ENOUGH_DATA');
  return { ...chart, data: { kind: request.kind, labels, series } };
}

function requireNumbers(column: TableColumn | undefined): TableColumn {
  if (!column) throw new AppError('INVALID_REQUEST');
  if (column.type !== 'number') throw new AppError('CHART_NO_NUMBERS');
  if (column.hasMixedUnits) throw new AppError('CHART_MIXED_UNITS');
  return column;
}

/** Values with different units cannot share one axis. */
function commonUnit(columns: TableColumn[]): string | undefined {
  const units = new Set(columns.map(({ unit }) => unit));
  if (units.size > 1) throw new AppError('CHART_MIXED_UNITS');
  return columns[0]?.unit;
}

function chooseCalculation(
  { values, calculation }: ChartRequest,
  columns: TableColumn[],
  notes: string[],
): Calculation {
  if (values.length === 0) return 'count';
  if (calculation === 'sum' && !columns.every(canAdd)) {
    notes.push('These values cannot be added up, so the chart shows averages.');
    return 'average';
  }
  return calculation;
}

const withUnit = (name: string, unit: string | undefined) =>
  unit === undefined ? name : `${name} (${unit})`;

const valueName = (columns: TableColumn[]) =>
  columns.length === 1 ? (columns[0]?.name ?? '') : 'Value';

function describeValues(
  columns: TableColumn[],
  { labels }: ChartRequest,
  calculation: Calculation,
): string {
  if (columns.length === 0) return 'Number of rows';
  const first = columns[0]?.name ?? '';
  const last = columns.at(-1)?.name ?? '';
  const isWide = labels === 'columns' && columns.length > 1;
  const names = isWide
    ? `from ${first} to ${last}`
    : columns.length > 3
      ? `${columns.length} columns`
      : columns.map(({ name }) => name).join(', ');
  if (calculation === 'count') return `Number of values ${isWide ? names : `in ${names}`}`;
  return `${calculationNames[calculation]} ${isWide ? `values ${names}` : names}`;
}

export function describeFilters(filters: RowFilter[], { columns }: Table): string {
  return filters
    .map(({ column, operator, value }) =>
      [columns[column]?.name ?? '', operatorNames[operator], value].join(' '),
    )
    .join(' and ');
}

const withFilters = (title: string, { filters }: ChartRequest, table: Table) =>
  filters.length === 0 ? title : `${title}, where ${describeFilters(filters, table)}`;

interface Grouped {
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
  xLabel?: string;
}

const numbersIn = (rows: TableRow[], index: number) =>
  rows.map(({ cells }) => cells[index]).filter((cell) => typeof cell === 'number');

/** Divides the rows by the values of a column. The largest groups are kept if there are too many. */
function splitRows(
  table: Table,
  rows: TableRow[],
  split: number | null,
  fallbackName: string,
  most: number,
  notes: string[],
): { name: string; rows: TableRow[] }[] {
  if (split === null) return [{ name: fallbackName, rows }];
  const column = table.columns[split];
  if (!column) throw new AppError('INVALID_REQUEST');
  const groups = Map.groupBy(rows, ({ cells }) => nameOf(cells[split], column));
  const sorted = [...groups].map(([name, members]) => ({ name, rows: members }));
  if (sorted.length <= most) return sorted;
  notes.push(
    `${column.name} has ${formatNumber(sorted.length)} different values. The chart shows the ${most} with the most rows.`,
  );
  return sorted.sort((a, b) => b.rows.length - a.rows.length).slice(0, most);
}

const nameOf = (cell: CellValue | undefined, column: TableColumn) =>
  isBlank(cell) ? noName : formatValue(cell, column);

/** The names of the value columns are the labels, such as "2024" and "2025". */
function groupByColumns(
  table: Table,
  rows: TableRow[],
  { values, split, calculation }: ChartRequest,
  notes: string[],
): Grouped {
  const names = values.map((index) => table.columns[index]?.name ?? '');
  const groups = splitRows(table, rows, split, calculationNames[calculation], mostSeries, notes);
  return {
    labels: names,
    series: groups.map(({ name, rows: members }) => ({
      name,
      values: values.map((index) => combine(numbersIn(members, index), calculation)),
    })),
  };
}

function groupByRows(
  table: Table,
  rows: TableRow[],
  request: ChartRequest,
  notes: string[],
): Grouped {
  const { labels: index, values, split, calculation, kind } = request;
  const column = typeof index === 'number' ? table.columns[index] : undefined;
  if (typeof index !== 'number' || !column) throw new AppError('CHART_NO_LABELS');
  const groups = groupLabels(rows, index, column, request.period);

  // Several columns are already several series, so only one of them can be divided further.
  const divided = values.length > 1 ? null : split;
  const parts = splitRows(table, rows, divided, valueLabel(table, values), mostSeries, notes);
  const makeSeries = (name: string, members: ReadonlySet<TableRow>, valueIndex?: number) => ({
    name,
    values: groups.list.map(({ rows: labelRows }) => {
      const used =
        members.size === rows.length ? labelRows : labelRows.filter((r) => members.has(r));
      if (valueIndex === undefined) return used.length;
      return combine(numbersIn(used, valueIndex), calculation);
    }),
  });
  const everything = new Set(rows);
  const series =
    values.length > 1
      ? values
          .slice(0, mostSeries)
          .map((value) => makeSeries(table.columns[value]?.name ?? '', everything, value))
      : parts.map(({ name, rows: members }) => makeSeries(name, new Set(members), values[0]));
  if (values.length > mostSeries) {
    notes.push(`The chart shows the first ${mostSeries} of ${values.length} columns.`);
  }

  const grouped = {
    labels: groups.list.map(({ label }) => label),
    series,
    xLabel: groups.name ?? column.name,
  };
  if (groups.isOrdered) return keepLast(grouped, notes);
  return kind === 'pie' ? grouped : keepLargest(grouped, column.name, notes);
}

const valueLabel = (table: Table, values: number[]) =>
  values[0] === undefined ? 'Rows' : (table.columns[values[0]]?.name ?? '');

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Groups the rows by their label. Periods and numbers are sorted, and names are not. */
function groupLabels(
  rows: TableRow[],
  index: number,
  column: TableColumn,
  period: PeriodLength | null,
) {
  const named = rows.filter(({ cells }) => !isBlank(cells[index]));
  const periods = readPeriods(named.map(({ cells }) => cells[index] ?? null));
  if (periods && named.length > 0) {
    const chosen = period ? joinPeriods(periods, period) : choosePeriods(periods);
    const kind = chosen[0]?.kind;
    const isJoined = kind !== periods[0]?.kind;
    const groups = new Map<number, { label: string; rows: TableRow[] }>();
    for (const [at, row] of named.entries()) {
      const { order = 0, label = '' } = chosen[at] ?? {};
      const group = groups.get(order);
      if (group) group.rows.push(row);
      else groups.set(order, { label, rows: [row] });
    }
    const list = [...groups].sort(([a], [b]) => a - b).map(([, group]) => group);
    return { list, isOrdered: true, ...(isJoined && kind ? { name: titleCase(kind) } : {}) };
  }
  const groups = Map.groupBy(rows, ({ cells }) => nameOf(cells[index], column));
  const list = [...groups].map(([label, members]) => ({ label, rows: members }));
  if (column.type !== 'number') return { list, isOrdered: false };
  const position = ({ rows: [row] }: (typeof list)[number]) =>
    Number(row?.cells[index] ?? Infinity);
  return { list: list.sort((a, b) => position(a) - position(b)), isOrdered: true };
}

function keepLast(grouped: Grouped, notes: string[]): Grouped {
  const { labels, series } = grouped;
  if (labels.length <= mostPoints) return grouped;
  notes.push(`The chart shows the last ${mostPoints} of ${formatNumber(labels.length)} values.`);
  return {
    ...grouped,
    labels: labels.slice(-mostPoints),
    series: series.map(({ name, values }) => ({ name, values: values.slice(-mostPoints) })),
  };
}

/** Sorts groups by size, because that is easier to compare than the order of the file. */
function keepLargest(grouped: Grouped, name: string, notes: string[]): Grouped {
  const { labels, series } = grouped;
  const size = (at: number) =>
    series.reduce((total, { values }) => total + (values[at] ?? -Infinity), 0);
  const order = [...labels.keys()].sort((a, b) => size(b) - size(a) || a - b).slice(0, mostBars);
  if (labels.length > mostBars) {
    notes.push(
      `${name} has ${formatNumber(labels.length)} different values. The chart shows the ${mostBars} highest.`,
    );
  }
  return {
    ...grouped,
    labels: order.map((at) => labels[at] ?? ''),
    series: series.map((one) => ({ ...one, values: order.map((at) => one.values[at] ?? null) })),
  };
}

/** A pie shows parts of a whole, so the values must be amounts that can be added. */
function toPie(
  labels: string[],
  series: Grouped['series'],
  calculation: Calculation,
  notes: string[],
): ChartData {
  const [only] = series;
  if (!only || series.length > 1 || (calculation !== 'sum' && calculation !== 'count')) {
    throw new AppError('CHART_NO_SHARES');
  }
  if (only.values.some((value) => value !== null && value < 0)) {
    throw new AppError('CHART_NEGATIVE_SHARES');
  }
  const slices = labels
    .map((name, index) => ({ name, value: only.values[index] ?? 0 }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  if (slices.length === 0) throw new AppError('CHART_NO_NUMBERS');
  if (slices.length <= mostSeries) return { kind: 'pie', slices };
  const others = slices.slice(mostSeries - 1);
  notes.push(`"Other" holds the ${formatNumber(others.length)} smallest parts.`);
  return {
    kind: 'pie',
    slices: [
      ...slices.slice(0, mostSeries - 1),
      { name: 'Other', value: sum(others.map(({ value }) => value)) },
    ],
  };
}

function scatter(
  table: Table,
  rows: TableRow[],
  request: ChartRequest,
  notes: string[],
): Pick<CalculatedChart, 'title' | 'xLabel' | 'yLabel' | 'data'> {
  const { labels: x, values, split } = request;
  const [y] = values;
  const xColumn = typeof x === 'number' ? requireNumbers(table.columns[x]) : undefined;
  const yColumn = y === undefined ? undefined : table.columns[y];
  if (typeof x !== 'number' || !xColumn || y === undefined || !yColumn) {
    throw new AppError('CHART_NO_NUMBERS');
  }
  const groups = splitRows(table, rows, split, yColumn.name, mostPointSeries, notes);
  let count = 0;
  const series = groups
    .map(({ name, rows: members }) => ({
      name,
      points: members.flatMap(({ cells }): [number, number][] => {
        const [horizontal, vertical] = [cells[x], cells[y]];
        if (typeof horizontal !== 'number' || typeof vertical !== 'number') return [];
        count += 1;
        return count > mostMarks ? [] : [[horizontal, vertical]];
      }),
    }))
    .filter(({ points }) => points.length > 0);
  if (series.length === 0) throw new AppError('CHART_NO_NUMBERS');
  if (count > mostMarks) {
    notes.push(
      `The chart shows the first ${formatNumber(mostMarks)} of ${formatNumber(count)} points.`,
    );
  }
  return {
    title: withFilters(`${yColumn.name} and ${xColumn.name}`, request, table),
    xLabel: withUnit(xColumn.name, xColumn.unit),
    yLabel: withUnit(yColumn.name, yColumn.unit),
    data: { kind: 'scatter', series },
  };
}

/** Divides the range of the values into equal parts with round borders. */
export function toBins(values: number[]): { from: number; to: number; count: number }[] {
  let lowest = Infinity;
  let highest = -Infinity;
  for (const value of values) {
    lowest = Math.min(lowest, value);
    highest = Math.max(highest, value);
  }
  const wanted = Math.min(mostBins, Math.ceil(Math.log2(values.length) + 1));
  const range = highest - lowest || Math.abs(highest) || 1;
  const power = 10 ** Math.floor(Math.log10(range / wanted));
  const step = ([1, 2, 5, 10].find((factor) => factor * power * wanted >= range) ?? 10) * power;
  const first = Math.floor(round(lowest / step));
  const last = Math.max(first, Math.ceil(round(highest / step)) - 1);
  const bins = Array.from({ length: last - first + 1 }, (_, index) => ({
    from: round((first + index) * step),
    to: round((first + index + 1) * step),
    count: 0,
  }));
  for (const value of values) {
    // The highest value belongs to the last part.
    const index = Math.min(bins.length - 1, Math.floor(round(value / step)) - first);
    const bin = bins[index];
    if (bin) bin.count += 1;
  }
  return bins;
}
