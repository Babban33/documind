import { columnName, parseRange } from './cells';
import type { CellValue, DocumentType, TableColumn } from './documents';
import type { SourceLocation } from './location';

/** A table that was found in a document. */
export interface TableItem {
  id: number;
  name: string;
  documentId: number;
  documentName: string;
  documentType: DocumentType;
  folderPath: string;
  versionNumber: number;
  location: SourceLocation;
  columns: TableColumn[];
  rowCount: number;
  /** Tables that were found by their layout need a look from the user before they are used. */
  confirmed: boolean;
}

export interface TablePage {
  total: number;
  items: TableItem[];
}

export interface TableRow {
  /** Counted from 0. */
  position: number;
  /** Number of the row, paragraph or line in the document. */
  sourceRow: number | null;
  /** The text of the row as it is in the document, if it cannot be found by its number. */
  excerpt: string | null;
  cells: CellValue[];
}

/** One value of a table and the row that it comes from. */
export interface CellReference {
  value: CellValue;
  row: Omit<TableRow, 'cells'>;
}

export interface NumberSummary {
  kind: 'number';
  /** Cells that hold a number. */
  count: number;
  /** Null if adding makes no sense, such as for percentages. */
  sum: number | null;
  average: number;
  median: number;
  /** How far the values are spread around the average. Null for a single value. */
  deviation: number | null;
  minimum: CellReference;
  maximum: CellReference;
}

export interface DateSummary {
  kind: 'date';
  count: number;
  minimum: CellReference;
  maximum: CellReference;
}

export interface TextSummary {
  kind: 'text' | 'boolean';
  count: number;
  distinct: number;
  /** The most frequent values. */
  frequent: { value: CellValue; count: number }[];
}

export interface ColumnSummary {
  blank: number;
  /** Cells that hold something else than the type of the column. */
  other: number;
  /** Missing if there is nothing to describe, or if the column mixes currencies. */
  values: NumberSummary | DateSummary | TextSummary | null;
}

export interface TableSummary {
  columns: ColumnSummary[];
  /** Rows that already hold totals. They are left out, so that nothing is counted twice. */
  totalRows: Omit<TableRow, 'cells'>[];
  /** The column that orders the rows in time, such as dates, months or years. */
  periodColumn: number | null;
  /** Columns that stand for periods themselves, such as "2024" and "2025". */
  periodColumns: number[];
}

/** What to follow over time. */
export type TrendRequest =
  /** A column with numbers, for the periods in another column. */
  | {
      by: 'rows';
      column: number;
      /** What to do with several values of one period. Percentages are always averaged. */
      combine?: 'sum' | 'average' | undefined;
    }
  /** Columns such as "2024" and "2025", for one row or for the sum of all rows. */
  | { by: 'columns'; row: number | null };

export interface TrendPeriod {
  label: string;
  value: number;
  /** Compared with the period before. Null for the first one. */
  change: number | null;
  /** The same in percent. Null if percentages make no sense here. */
  growth: number | null;
  /** How many rows were added up. */
  count: number;
  /** The first row or the column that the value comes from. */
  row: Omit<TableRow, 'cells'> | null;
  column: number;
}

export interface Trend {
  /** The length of one period. */
  period: 'day' | 'month' | 'quarter' | 'year';
  combined: 'sum' | 'average';
  unit?: string;
  periods: TrendPeriod[];
  /** Change from the first to the last period. */
  change: number;
  /** The same in percent. Null if the first value is zero or negative. */
  growth: number | null;
  /** The steady growth for each period that leads to the same result, in percent. */
  averageGrowth: number | null;
  /** From a straight line through all values. Null for fewer than three periods. */
  line: {
    /** Change for each period. */
    slope: number;
    /** From 0, no line at all, to 1, all values on the line. */
    fit: number;
    direction: 'rising' | 'falling' | 'unclear';
  } | null;
}

/** Whether the numbers of a column name something, so that adding them makes no sense. */
export const isIdentifier = ({ name }: Pick<TableColumn, 'name'>) =>
  /(?:^|[\s_-])(?:id|code|nr\.?|no\.?|number|zip|postcode|phone|year)$/i.test(name.trim());

type Located = Pick<TableItem, 'location' | 'columns'>;
export interface CellTarget {
  location: SourceLocation;
  excerpt: string;
}

/** The place of a column in its document, or of the table if the document has no cells. */
export function columnSource({ location }: Located, column: number): CellTarget {
  const range = location.kind === 'cells' ? parseRange(location.range) : undefined;
  if (location.kind !== 'cells' || !range) return { location, excerpt: '' };
  const name = columnName(range.firstColumn + column);
  const cells = `${name}${range.firstRow + 1}:${name}${range.lastRow + 1}`;
  return { location: { ...location, range: cells }, excerpt: '' };
}

/** The place of a row in its document, or of one of its cells if the document has cells. */
export function rowSource(
  { location, columns }: Located,
  row: Omit<TableRow, 'cells'>,
  column?: number,
): CellTarget {
  const { sourceRow } = row;
  const excerpt = row.excerpt ?? '';
  if (sourceRow === null) return { location, excerpt };
  switch (location.kind) {
    case 'cells': {
      const first = parseRange(location.range)?.firstColumn ?? 0;
      const from = columnName(first + (column ?? 0)) + String(sourceRow);
      const to = columnName(first + (column ?? columns.length - 1)) + String(sourceRow);
      return { location: { ...location, range: from === to ? from : `${from}:${to}` }, excerpt };
    }
    case 'section':
      return { location: { ...location, paragraph: sourceRow }, excerpt };
    case 'lines':
      return { location: { ...location, start: sourceRow, end: sourceRow }, excerpt };
    default:
      return { location, excerpt };
  }
}
