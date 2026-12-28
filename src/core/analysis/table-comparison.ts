import type { ChartData } from '../../shared/domain/chart';
import { type CalculatedChart, calculationNames } from '../../shared/domain/chart-request';
import type { TableColumn } from '../../shared/domain/documents';
import { isIdentifier, type TableItem } from '../../shared/domain/tables';
import { AppError } from '../../shared/errors';
import { canAdd } from './charts';
import type { DataTables } from './data-tables';

/** The same column in tables of several documents, with one value for each document. */
export interface ComparedColumn {
  name: string;
  calculation: 'sum' | 'average';
  unit?: string;
  values: { table: TableItem; value: number; rowCount: number }[];
  chart: CalculatedChart;
}

type Tables = Pick<DataTables, 'list' | 'value' | 'chart'>;

const tablesOfDocument = 50;
const mostColumns = 4;
/** With more names, one bar for each document says more. */
const mostLabels = 12;
const leastCommonLabels = 0.5;

const keyOf = ({ name }: TableColumn) =>
  name
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

interface Match {
  table: TableItem;
  index: number;
  column: TableColumn;
}

/** Compares the columns that tables of different documents have in common. No model is used. */
export async function compareTables(
  tables: Tables,
  documentIds: number[],
  isWanted: (column: TableColumn) => boolean = () => true,
): Promise<ComparedColumn[]> {
  const byKey = new Map<string, Map<number, Match>>();
  for (const documentId of documentIds) {
    const { items } = tables.list({ documentId, confirmed: true }, 0, tablesOfDocument);
    for (const table of items) {
      for (const [index, column] of table.columns.entries()) {
        const { type, hasMixedUnits } = column;
        if (type !== 'number' || hasMixedUnits || isIdentifier(column) || !isWanted(column)) {
          continue;
        }
        const matches = byKey.get(keyOf(column)) ?? new Map<number, Match>();
        const known = matches.get(documentId);
        if (!known || known.table.rowCount < table.rowCount) {
          matches.set(documentId, { table, index, column });
        }
        byKey.set(keyOf(column), matches);
      }
    }
  }

  const compared: ComparedColumn[] = [];
  const candidates = [...byKey.values()]
    .map((matches) => [...matches.values()])
    // Amounts in different units cannot be compared.
    .filter((matches) => new Set(matches.map(({ column }) => column.unit)).size === 1)
    .filter((matches) => matches.length > 1)
    .sort((a, b) => b.length - a.length);
  for (const matches of candidates) {
    if (compared.length === mostColumns) break;
    try {
      const result = await compare(tables, matches);
      if (result) compared.push(result);
    } catch (error) {
      // A column without numbers in one of the tables has nothing to compare.
      if (!(error instanceof AppError)) throw error;
    }
  }
  return compared;
}

async function compare(tables: Tables, matches: Match[]): Promise<ComparedColumn | undefined> {
  const [first] = matches;
  if (!first) return undefined;
  const { name, unit } = first.column;
  const calculation = matches.every(({ column }) => canAdd(column)) ? 'sum' : 'average';
  const values: ComparedColumn['values'] = [];
  for (const { table, index: column } of matches) {
    const { value, rowCount } = await tables.value(table.id, { column, calculation, filters: [] });
    values.push({ table, value, rowCount });
  }
  const base = { name, calculation, values, ...(unit === undefined ? {} : { unit }) } as const;
  const names = nameTables(matches.map(({ table }) => table));
  const title = `${calculationNames[calculation]} ${name}`;
  const rowCount = values.reduce((total, { rowCount: rows }) => total + rows, 0);
  const shared = {
    title,
    yLabel: unit === undefined ? name : `${name} (${unit})`,
    rowCount,
    notes: [],
    ...(unit === undefined ? {} : { unit }),
  };
  const detailed = await compareByLabel(tables, matches, names, calculation);
  if (detailed) {
    const { label, data } = detailed;
    return { ...base, chart: { ...shared, title: `${title} by ${label}`, xLabel: label, data } };
  }
  const data: ChartData = {
    kind: 'bar',
    labels: names,
    series: [{ name, values: values.map(({ value }) => value) }],
  };
  return { ...base, chart: { ...shared, title: `${title} by document`, data } };
}

/** Draws one series for each document, if the tables name their rows alike. */
async function compareByLabel(
  tables: Tables,
  matches: Match[],
  names: string[],
  calculation: 'sum' | 'average',
): Promise<{ label: string; data: ChartData } | undefined> {
  const [first, ...others] = matches;
  if (!first) return undefined;
  for (const [index, column] of first.table.columns.entries()) {
    if (column.type !== 'text' && column.type !== 'date') continue;
    const places = [
      index,
      ...others.map(({ table }) => table.columns.findIndex((own) => keyOf(own) === keyOf(column))),
    ];
    if (places.includes(-1)) continue;
    const charts: CalculatedChart[] = [];
    for (const [at, match] of matches.entries()) {
      charts.push(
        await tables.chart(match.table.id, {
          kind: 'bar',
          labels: places[at] ?? 0,
          period: column.type === 'date' ? 'month' : null,
          values: [match.index],
          split: null,
          calculation,
          filters: [],
        }),
      );
    }
    const lists = charts.map(({ data }) => ('labels' in data ? data.labels : []));
    const all = [...new Set(lists.flat())];
    const common = all.filter((label) => lists.every((list) => list.includes(label)));
    if (all.length < 2 || all.length > mostLabels) continue;
    if (common.length < all.length * leastCommonLabels) continue;
    return {
      label: column.name,
      data: {
        kind: 'bar',
        labels: all,
        series: charts.map(({ data }, at) => ({
          name: names[at] ?? '',
          values: all.map((label) => {
            const place = lists[at]?.indexOf(label) ?? -1;
            return 'labels' in data ? (data.series[0]?.values[place] ?? null) : null;
          }),
        })),
      },
    };
  }
  return undefined;
}

/** Files in different folders can have the same name. */
function nameTables(items: TableItem[]): string[] {
  const names = items.map(({ documentName }) => documentName);
  return items.map(({ documentName, folderPath }) =>
    names.filter((name) => name === documentName).length > 1 && folderPath
      ? `${folderPath}/${documentName}`
      : documentName,
  );
}
