import { and, asc, count, eq, gt, or, sql, type SQL } from 'drizzle-orm';
import type { CalculatedChart, ChartRequest } from '../../shared/domain/chart-request';
import type { CellValue, TableColumn } from '../../shared/domain/documents';
import type { SourceLocation } from '../../shared/domain/location';
import type { SearchResult } from '../../shared/domain/search';
import { parseRange } from '../../shared/domain/cells';
import {
  type CellReference,
  type ColumnSummary,
  type TableItem,
  type TablePage,
  type TableRow,
  type TableSummary,
  type Trend,
  type TrendPeriod,
  type TrendRequest,
} from '../../shared/domain/tables';
import { AppError } from '../../shared/errors';
import type { Database } from '../db/database';
import { chunks, dataRows, dataTables, documents, documentVersions } from '../db/schema';
import type { Library } from '../library/library';
import { choosePeriods, type Period, readPeriod, readPeriods } from './periods';
import {
  calculateChart,
  calculateValue,
  type CalculatedValue,
  canAdd,
  type ValueRequest,
} from './charts';
import { average, describeTrend, deviation, growth, median, sum } from './statistics';
import { isBlank } from './values';

const rowsInBlock = 2000;
const frequentValues = 5;
/** Share of rows that must name a period, so that a column can order the table in time. */
const periodShare = 0.9;

export interface TableFilter {
  documentId?: number | undefined;
  /** A part of the name of the table or its document. */
  name?: string | undefined;
  confirmed?: boolean | undefined;
}

type RowReference = Omit<TableRow, 'cells'>;
const referenceOf = ({ position, sourceRow, excerpt }: TableRow): RowReference => ({
  position,
  sourceRow,
  excerpt,
});

/** Rows such as "Total" repeat values of other rows. */
export function isTotalRow(cells: CellValue[]): boolean {
  const label = cells.find((cell) => !isBlank(cell));
  if (typeof label !== 'string') return false;
  return /^(?:(?:grand|overall|sub)[\s-]?)?totals?\b|\b(?:sub)?total:?$|^(?:sum|average):?$/i.test(
    label.trim(),
  );
}

/** Finds and calculates with the tables of documents. The language model has no part in this. */
export class DataTables {
  readonly #db: Database;
  readonly #library: Library;

  constructor(db: Database, library: Library) {
    this.#db = db;
    this.#library = library;
  }

  /** The tables of the current versions. */
  list({ documentId, name, confirmed }: TableFilter, offset: number, limit: number): TablePage {
    const contains = (column: typeof dataTables.name | typeof documents.name) =>
      sql`instr(lower(${column}), lower(${name})) > 0`;
    const condition = and(
      eq(documents.currentVersionId, dataTables.versionId),
      documentId === undefined ? undefined : eq(documents.id, documentId),
      name ? or(contains(dataTables.name), contains(documents.name)) : undefined,
      confirmed === undefined ? undefined : eq(dataTables.confirmed, confirmed),
    );
    const [total] = this.#db
      .select({ value: count() })
      .from(dataTables)
      .innerJoin(documentVersions, eq(documentVersions.id, dataTables.versionId))
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(condition)
      .all();
    return { total: total?.value ?? 0, items: this.#items(condition, offset, limit) };
  }

  get(tableId: number): TableItem {
    const [item] = this.#items(eq(dataTables.id, tableId), 0, 1);
    if (!item) throw new AppError('NOT_FOUND');
    return item;
  }

  #items(condition: SQL | undefined, offset: number, limit: number): TableItem[] {
    const paths = this.#library.folderPaths();
    return this.#db
      .select({ table: dataTables, document: documents, versionNumber: documentVersions.number })
      .from(dataTables)
      .innerJoin(documentVersions, eq(documentVersions.id, dataTables.versionId))
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(condition)
      .orderBy(sql`lower(${documents.name})`, asc(documents.id), asc(dataTables.ordinal))
      .limit(limit)
      .offset(offset)
      .all()
      .map(({ table, document, versionNumber }) => ({
        id: table.id,
        name: table.name,
        documentId: document.id,
        documentName: document.name,
        documentType: document.type,
        folderPath: paths.get(document.folderId ?? 0) ?? '',
        versionNumber,
        location: table.location,
        columns: table.columns,
        rowCount: table.rowCount,
        confirmed: table.confirmed,
      }));
  }

  rows(tableId: number, offset: number, limit: number): TableRow[] {
    return this.#db
      .select({
        position: dataRows.position,
        sourceRow: dataRows.sourceRow,
        excerpt: dataRows.excerpt,
        cells: dataRows.cells,
      })
      .from(dataRows)
      .where(and(eq(dataRows.tableId, tableId), gt(dataRows.position, offset - 1)))
      .orderBy(asc(dataRows.position))
      .limit(limit)
      .all();
  }

  /** The text of the document where the table starts, so that a calculation can be checked. */
  passage(table: TableItem): SearchResult {
    const { documentId, documentName, documentType: type, folderPath, versionNumber } = table;
    const near = this.#db
      .select({ id: chunks.id, text: chunks.text, location: chunks.location })
      .from(chunks)
      .innerJoin(dataTables, eq(dataTables.versionId, chunks.versionId))
      .where(eq(dataTables.id, table.id))
      .orderBy(asc(chunks.ordinal))
      .all()
      .filter(({ location }) => isNear(location, table.location));
    const [first] = this.rows(table.id, 0, 1);
    const start = squeeze(first?.excerpt ?? '');
    const found =
      (start ? near.find(({ text }) => squeeze(text).includes(start)) : undefined) ?? near[0];
    return {
      // Search passages are made after the tables, so there can be none yet.
      chunkId: found?.id ?? 0,
      documentId,
      documentName,
      type,
      folderPath,
      versionNumber,
      location: table.location,
      text: found?.text ?? table.columns.map(({ name }) => name).join(' | '),
      matches: [],
    };
  }

  /** The user looked at a table that was found by its layout, and it is right. */
  confirm(tableId: number): void {
    this.get(tableId);
    this.#db.update(dataTables).set({ confirmed: true }).where(eq(dataTables.id, tableId)).run();
  }

  /** Forgets a table that is wrong. Its document does not change. */
  remove(tableId: number): void {
    this.#db.delete(dataTables).where(eq(dataTables.id, tableId)).run();
  }

  /** Reads all rows in blocks, so that large tables do not stop other work. */
  async #read(tableId: number): Promise<{
    table: TableItem;
    rows: TableRow[];
    totalRows: RowReference[];
  }> {
    const table = this.get(tableId);
    if (!table.confirmed) throw new AppError('TABLE_UNCONFIRMED');
    const rows: TableRow[] = [];
    const totalRows: RowReference[] = [];
    for (let offset = 0; offset < table.rowCount; offset += rowsInBlock) {
      for (const row of this.rows(tableId, offset, rowsInBlock)) {
        if (isTotalRow(row.cells)) totalRows.push(referenceOf(row));
        else rows.push(row);
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    return { table, rows, totalRows };
  }

  async summary(tableId: number): Promise<TableSummary> {
    const { table, rows, totalRows } = await this.#read(tableId);
    const columns: ColumnSummary[] = [];
    for (const [index, column] of table.columns.entries()) {
      columns.push(summarise(column, index, rows));
      await new Promise((resolve) => setImmediate(resolve));
    }
    return {
      columns,
      totalRows,
      periodColumn: findPeriodColumn(table.columns, rows),
      periodColumns: findPeriodColumns(table.columns),
    };
  }

  async chart(tableId: number, request: ChartRequest): Promise<CalculatedChart> {
    const { table, rows } = await this.#read(tableId);
    return calculateChart(table, rows, request);
  }

  /** Calculates one number, such as the average of a column. */
  async value(tableId: number, request: ValueRequest): Promise<CalculatedValue> {
    const { table, rows } = await this.#read(tableId);
    return calculateValue(table, rows, request);
  }

  async trend(tableId: number, request: TrendRequest): Promise<Trend> {
    const { table, rows } = await this.#read(tableId);
    return request.by === 'rows'
      ? trendOfRows(table.columns, rows, request)
      : trendOfColumns(table.columns, rows, request.row);
  }
}

const squeeze = (text: string) => text.replace(/[\s|]+/g, ' ').trim();

/** Whether a passage can hold the start of a table. */
function isNear(passage: SourceLocation, table: SourceLocation): boolean {
  if (passage.kind === 'page' && table.kind === 'page') return passage.page === table.page;
  if (passage.kind === 'section' && table.kind === 'section') {
    return passage.headings.join('\n') === table.headings.join('\n');
  }
  if (passage.kind === 'lines' && table.kind === 'lines') {
    return passage.start <= table.end && passage.end >= table.start;
  }
  if (passage.kind === 'cells' && table.kind === 'cells') {
    const [a, b] = [parseRange(passage.range), parseRange(table.range)];
    if (passage.sheet !== table.sheet || !a || !b) return false;
    return a.firstRow <= b.lastRow && a.lastRow >= b.firstRow;
  }
  return false;
}

function summarise(column: TableColumn, index: number, rows: TableRow[]): ColumnSummary {
  const present = rows.filter(({ cells }) => !isBlank(cells[index]));
  const matching =
    column.type === 'text'
      ? present
      : present.filter(({ cells }) => {
          const value = cells[index];
          // Dates are stored as text in one fixed form.
          return column.type === 'date'
            ? typeof value === 'string' && /^\d{4}-\d{2}-\d{2}|^\d{2}:\d{2}/.test(value)
            : typeof value === column.type;
        });
  const base = { blank: rows.length - present.length, other: present.length - matching.length };
  const [first] = matching;
  if (!first || column.hasMixedUnits) return { ...base, values: null };

  const valueOf = ({ cells }: TableRow) => cells[index] ?? null;
  const refer = (row: TableRow): CellReference => ({ value: valueOf(row), row: referenceOf(row) });
  if (column.type === 'text' || column.type === 'boolean') {
    const counts = new Map<CellValue, number>();
    for (const row of matching) counts.set(valueOf(row), (counts.get(valueOf(row)) ?? 0) + 1);
    const frequent = [...counts]
      .sort(([, a], [, b]) => b - a)
      .slice(0, frequentValues)
      .map(([value, times]) => ({ value, count: times }));
    const { type: kind } = column;
    return {
      ...base,
      values: { kind, count: matching.length, distinct: counts.size, frequent },
    };
  }

  let minimum = first;
  let maximum = first;
  for (const row of matching) {
    const value = valueOf(row) ?? '';
    if (value < (valueOf(minimum) ?? '')) minimum = row;
    if (value > (valueOf(maximum) ?? '')) maximum = row;
  }
  const range = { count: matching.length, minimum: refer(minimum), maximum: refer(maximum) };
  if (column.type === 'date') return { ...base, values: { kind: 'date', ...range } };

  const numbers = matching.map(valueOf).filter((value) => typeof value === 'number');
  return {
    ...base,
    values: {
      kind: 'number',
      ...range,
      sum: canAdd(column) ? sum(numbers) : null,
      average: average(numbers),
      median: median(numbers),
      deviation: deviation(numbers),
    },
  };
}

/** The first column whose values name periods. */
export function findPeriodColumn(columns: TableColumn[], rows: TableRow[]): number | null {
  // Dates are more exact than the names of months next to them.
  const order = [...columns.keys()].sort(
    (a, b) => Number(columns[b]?.type === 'date') - Number(columns[a]?.type === 'date'),
  );
  const found = order.find((index) => {
    const values = rows.map(({ cells }) => cells[index] ?? null).filter((cell) => !isBlank(cell));
    if (values.length < 2 || values.length < rows.length * periodShare) return false;
    const periods = readPeriods(values);
    return periods !== undefined && new Set(periods.map(({ order: at }) => at)).size > 1;
  });
  return found ?? null;
}

export function findPeriodColumns(columns: TableColumn[]): number[] {
  const found = [...columns.entries()].flatMap(([index, { name, type }]) => {
    const period = type === 'number' ? readPeriod(name) : undefined;
    return period ? [{ index, period }] : [];
  });
  const kind = found[0]?.period.kind;
  const same = found.filter(({ period }) => period.kind === kind);
  if (same.length < 2) return [];
  return same.sort((a, b) => a.period.order - b.period.order).map(({ index }) => index);
}

interface Point {
  period: Period;
  value: number;
  count: number;
  row: RowReference | null;
  column: number;
}

function trendOfRows(
  columns: TableColumn[],
  rows: TableRow[],
  { column: index, combine }: Extract<TrendRequest, { by: 'rows' }>,
): Trend {
  const column = columns[index];
  const periodColumn = findPeriodColumn(columns, rows);
  if (column?.type !== 'number' || column.hasMixedUnits || periodColumn === null) {
    throw new AppError('INVALID_REQUEST');
  }
  const found = rows.flatMap((row) => {
    const value = row.cells[index];
    const period = readPeriod(row.cells[periodColumn] ?? null);
    return typeof value === 'number' && period ? [{ row, value, period }] : [];
  });
  const periods = choosePeriods(found.map(({ period }) => period));
  const groups = new Map<number, { period: Period; row: TableRow; values: number[] }>();
  for (const [at, { row, value }] of found.entries()) {
    const period = periods[at];
    if (!period) continue;
    const group = groups.get(period.order);
    if (group) group.values.push(value);
    else groups.set(period.order, { period, row, values: [value] });
  }
  const combined = canAdd(column) ? (combine ?? 'sum') : 'average';
  const points = [...groups.values()]
    .sort((a, b) => a.period.order - b.period.order)
    .map(({ period, row, values }): Point => ({
      period,
      value: combined === 'sum' ? sum(values) : average(values),
      count: values.length,
      row: referenceOf(row),
      column: index,
    }));
  return toTrend(points, combined, column.unit);
}

function trendOfColumns(columns: TableColumn[], rows: TableRow[], position: number | null): Trend {
  const used = findPeriodColumns(columns);
  const chosen = position === null ? rows : rows.filter((row) => row.position === position);
  const units = new Set(used.map((index) => columns[index]?.unit));
  const hasMixedUnits = units.size > 1 || used.some((index) => columns[index]?.hasMixedUnits);
  if (used.length === 0 || hasMixedUnits) throw new AppError('INVALID_REQUEST');
  const [unit] = units;
  const combined = unit === '%' ? 'average' : 'sum';
  const points = used.flatMap((index): Point[] => {
    const column = columns[index];
    const period = column && readPeriod(column.name);
    const values = chosen
      .map(({ cells }) => cells[index])
      .filter((value) => typeof value === 'number');
    if (!period || values.length === 0) return [];
    return [
      {
        period,
        value: combined === 'sum' ? sum(values) : average(values),
        count: values.length,
        row: position === null || !chosen[0] ? null : referenceOf(chosen[0]),
        column: index,
      },
    ];
  });
  return toTrend(points, combined, unit);
}

const lengths = {
  day: 'day',
  month: 'month',
  'month of year': 'month',
  quarter: 'quarter',
  'quarter of year': 'quarter',
  year: 'year',
} as const;

function toTrend(points: Point[], combined: Trend['combined'], unit?: string): Trend {
  const [first] = points;
  if (!first || points.length < 2) throw new AppError('NOT_ENOUGH_DATA');
  const isPercentage = unit === '%';
  const periods = points.map(({ period, value, ...rest }, index): TrendPeriod => {
    const previous = points[index - 1]?.value;
    return {
      ...rest,
      label: period.label,
      value,
      change: previous === undefined ? null : sum([value, -previous]),
      growth: previous === undefined || isPercentage ? null : growth(previous, value),
    };
  });
  const description = describeTrend(
    points.map(({ value }) => value),
    points.map(({ period }) => period.order),
  );
  const isDaily = first.period.kind === 'day';
  return {
    period: lengths[first.period.kind],
    combined,
    ...(unit === undefined ? {} : { unit }),
    periods,
    ...description,
    ...(isPercentage ? { growth: null } : {}),
    // A growth for each day would be far too small to say anything.
    ...(isPercentage || isDaily ? { averageGrowth: null } : {}),
  };
}
