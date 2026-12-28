import { z } from 'zod';
import type { ChartData } from './chart';
import { isIdentifier, type TableItem, type TableSummary } from './tables';

export const chartKinds = ['bar', 'line', 'area', 'pie', 'scatter', 'histogram'] as const;
export type ChartKind = (typeof chartKinds)[number];

export const calculations = ['sum', 'average', 'count', 'minimum', 'maximum'] as const;
export type Calculation = (typeof calculations)[number];

export const filterOperators = ['is', 'isNot', 'contains', 'atLeast', 'atMost'] as const;

/** Lengths to which dates can be joined. */
export const periodLengths = ['month', 'quarter', 'year'] as const;
export type PeriodLength = (typeof periodLengths)[number];

const column = z.number().int().min(0);

export const rowFilterSchema = z
  .object({ column, operator: z.enum(filterOperators), value: z.string().trim().max(200) })
  .strict();
export type RowFilter = z.infer<typeof rowFilterSchema>;

export const operatorNames: Record<RowFilter['operator'], string> = {
  is: 'is',
  isNot: 'is not',
  contains: 'contains',
  atLeast: 'is at least',
  atMost: 'is at most',
};

/** What to draw. It names columns and never contains a value of the result. */
export const chartRequestSchema = z
  .object({
    kind: z.enum(chartKinds),
    /**
     * The column whose values name the bars or points, or `columns` if the names of the value
     * columns do that. For a scatter chart, the column with the horizontal positions.
     */
    labels: z.union([column, z.literal('columns')]).nullable(),
    /** Joins the dates of the labels to longer periods. */
    period: z.enum(periodLengths).nullable(),
    /** The columns with the numbers. Empty means to count rows. */
    values: z.array(column).max(30),
    /** Makes one series for each value of this column. */
    split: column.nullable(),
    calculation: z.enum(calculations),
    filters: z.array(rowFilterSchema).max(10),
  })
  .strict();
export type ChartRequest = z.infer<typeof chartRequestSchema>;

/** A chart whose values were calculated from the rows of a table. */
export interface CalculatedChart {
  title: string;
  xLabel?: string;
  yLabel?: string;
  data: ChartData;
  /** The unit that all values share. */
  unit?: string;
  /** The rows that the chart is based on. */
  rowCount: number;
  /** What a person has to know to understand the chart. */
  notes: string[];
}

export const calculationNames: Record<Calculation, string> = {
  sum: 'Total',
  average: 'Average',
  count: 'Number',
  minimum: 'Lowest',
  maximum: 'Highest',
};

const mostSeries = 8;

/** Chooses a chart that suits the contents of a table. */
export function suggestChart(
  { columns }: Pick<TableItem, 'columns'>,
  summary: TableSummary,
): ChartRequest | undefined {
  const base = { period: null, split: null, calculation: 'sum' as const, filters: [] };
  const distinct = (index: number) => {
    const values = summary.columns[index]?.values;
    return values?.kind === 'text' ? values.distinct : 0;
  };
  const indexes = [...columns.keys()];
  const numbers = indexes.filter((index) => {
    const found = columns[index];
    return summary.columns[index]?.values?.kind === 'number' && found && !isIdentifier(found);
  });
  const names = indexes.filter((index) => distinct(index) > 1);

  if (summary.periodColumns.length > 1) {
    const split = names.find((index) => distinct(index) <= mostSeries) ?? null;
    return {
      ...base,
      kind: 'line',
      labels: 'columns',
      values: summary.periodColumns.slice(0, 30),
      split,
    };
  }
  const [value] = numbers.filter((index) => index !== summary.periodColumn);
  if (summary.periodColumn !== null && value !== undefined) {
    return { ...base, kind: 'line', labels: summary.periodColumn, values: [value] };
  }
  // A column with few different names makes the clearest groups.
  const [name] = names.sort((a, b) => distinct(a) - distinct(b));
  if (name !== undefined) {
    const values = value === undefined ? [] : [value];
    const calculation = value === undefined ? 'count' : 'sum';
    return { ...base, kind: 'bar', labels: name, values, calculation };
  }
  if (value === undefined) return undefined;
  return { ...base, kind: 'histogram', labels: null, values: [value] };
}
