import { columnName, isEmptyMark } from '../shared/domain/cells';
import type { CellValue, TableColumn } from '../shared/domain/documents';
import type { ExtractedRow, ExtractedSegment } from '../shared/domain/extraction';
import type { SourceLocation } from '../shared/domain/location';
import type { ExtractionContext } from './extractor';
import { type GridCell, interpretSlashDates } from './values';

/** Rows of cells. Both are counted from 0, as in the file. */
export type Grid = (GridCell | undefined)[][];

/** Wider tables are cut. */
export const maximumColumns = 500;

export interface Region {
  /** Missing if no row looks like column names. */
  headerRow: number | undefined;
  /** Data rows. Empty rows inside are skipped. */
  rows: number[];
  firstColumn: number;
  lastColumn: number;
}

/** Share of values that must have the same type to give a column that type. */
const typeShare = 0.9;
const rowsToCheckForHeader = 20;
const rowsInSegment = 20;
const segmentLength = 1800;
const rowsInPart = 500;

const cellsOf = (row: Grid[number] | undefined) => (row ?? []).filter((cell) => cell !== undefined);

const isYear = ({ type, value }: GridCell) =>
  type === 'number' && Number.isInteger(value) && Number(value) >= 1900 && Number(value) <= 2100;

/** Years and dates can be column names, but not above other years, dates or texts. */
function namesPeriod(cell: GridCell, below: GridCell | undefined): boolean {
  if (!isYear(cell) && cell.type !== 'date') return false;
  if (!below || isEmptyMark(below.text)) return true;
  return below.type === 'number' && !isYear(below);
}

/** Column names are different texts that fill most of the width of the rows below. */
function isHeader(row: Grid[number] | undefined, width: number, below?: Grid[number]): boolean {
  const cells = cellsOf(row);
  const names = new Set(cells.map(({ text }) => text.toLowerCase()));
  return (
    cells.length >= Math.max(1, width * 0.6) &&
    (row ?? []).every(
      (cell, column) => !cell || cell.type === 'text' || namesPeriod(cell, below?.[column]),
    ) &&
    names.size === cells.length
  );
}

const hasValues = (row: Grid[number] | undefined) =>
  cellsOf(row).some(({ type }) => type !== 'text');

/** Finds the tables of a sheet: their column names, rows and width. */
export function findRegions(grid: Grid): Region[] {
  const filled = [...grid.keys()].filter((row) => cellsOf(grid[row]).length > 0);
  if (filled.length === 0) return [];

  // After an empty row, column names followed by values start another table.
  const starts = filled.filter((row, index) => {
    const previous = filled[index - 1];
    if (previous === undefined) return true;
    const next = filled[index + 1];
    if (previous === row - 1 || next === undefined) return false;
    const width = cellsOf(grid[next]).length;
    return width > 1 && isHeader(grid[row], width, grid[next]) && hasValues(grid[next]);
  });

  const regions: Region[] = [];
  let title: number[] = [];
  for (const [index, start] of starts.entries()) {
    const end = starts[index + 1] ?? Infinity;
    const rows = [...title, ...filled.filter((row) => row >= start && row < end)];
    // Single cells before a table are its title.
    title = end < Infinity && rows.every((row) => cellsOf(grid[row]).length === 1) ? rows : [];
    if (title.length === 0) regions.push(describeRegion(grid, rows));
  }
  return regions;
}

/** Takes all rows as one table, for tables whose borders are already known. */
export function findRegion(grid: Grid): Region | undefined {
  const rows = [...grid.keys()].filter((row) => cellsOf(grid[row]).length > 0);
  return rows.length === 0 ? undefined : describeRegion(grid, rows);
}

/** The most frequent number of filled cells. Titles and damaged rows have other widths. */
function typicalWidth(grid: Grid, rows: number[]): number {
  const counts = new Map<number, number>();
  for (const row of rows.slice(0, rowsToCheckForHeader * 2)) {
    const width = cellsOf(grid[row]).length;
    counts.set(width, (counts.get(width) ?? 0) + 1);
  }
  return [...counts].reduce((best, entry) =>
    entry[1] > best[1] || (entry[1] === best[1] && entry[0] > best[0]) ? entry : best,
  )[0];
}

function describeRegion(grid: Grid, rows: number[]): Region {
  const width = typicalWidth(grid, rows);
  const candidate = rows
    .slice(0, rowsToCheckForHeader)
    .findIndex((row, index) => isHeader(grid[row], width, grid[rows[index + 1] ?? -1]));
  const headerIndex = candidate >= 0 && candidate < rows.length - 1 ? candidate : undefined;
  const headerRow = headerIndex === undefined ? undefined : rows[headerIndex];

  const dataRows = headerIndex === undefined ? rows : rows.slice(headerIndex + 1);
  let firstColumn = Infinity;
  let lastColumn = 0;
  for (const row of headerRow === undefined ? dataRows : [headerRow, ...dataRows]) {
    grid[row]?.forEach((cell, column) => {
      if (!cell) return;
      firstColumn = Math.min(firstColumn, column);
      lastColumn = Math.max(lastColumn, column);
    });
  }
  return {
    headerRow,
    rows: dataRows,
    firstColumn,
    lastColumn,
  };
}

interface TypedColumn extends TableColumn {
  cells: CellValue[];
}

function describeColumn(grid: Grid, region: Region, column: number): TypedColumn {
  const cells = interpretSlashDates(region.rows.map((row) => grid[row]?.[column]));
  const present = cells.filter((cell) => cell !== undefined && !isEmptyMark(cell.text));
  const count = (type: TableColumn['type']) => present.filter((cell) => cell?.type === type).length;
  const type =
    (['number', 'date', 'boolean'] as const).find(
      (candidate) => present.length > 0 && count(candidate) >= present.length * typeShare,
    ) ?? 'text';
  const units = new Set(present.flatMap((cell) => (cell?.type === 'number' ? [cell.unit] : [])));
  const [unit, otherUnit] = [...units].filter((value) => value !== undefined);
  // Many tables write the currency only in some rows, but 0.5 and 50% are not the same.
  const hasMixedUnits = otherUnit !== undefined || (unit === '%' && units.size > 1);
  return {
    name: grid[region.headerRow ?? -1]?.[column]?.text ?? `Column ${columnName(column)}`,
    type,
    ...(type === 'number' && unit !== undefined && !hasMixedUnits ? { unit } : {}),
    ...(type === 'number' && hasMixedUnits ? { hasMixedUnits } : {}),
    // A value that does not fit the column keeps the form that the user wrote.
    cells: cells.map((cell) => {
      if (!cell) return null;
      return cell.type === type ? cell.value : cell.text;
    }),
  };
}

export function describeColumns(grid: Grid, region: Region): TypedColumn[] {
  const columns: TypedColumn[] = [];
  for (let column = region.firstColumn; column <= region.lastColumn; column++) {
    columns.push(describeColumn(grid, region, column));
  }
  return columns;
}

/** The description of a column that is stored with its table. */
export const withoutCells = ({ name, type, unit, hasMixedUnits }: TypedColumn): TableColumn => ({
  name,
  type,
  ...(unit === undefined ? {} : { unit }),
  ...(hasMixedUnits ? { hasMixedUnits } : {}),
});

export interface GridOptions {
  /** Name of the sheet. A CSV file has none. */
  sheet: string | null;
  name: string;
  /** The part of the document's progress that this sheet covers. */
  progress: [from: number, to: number];
}

/** Sends the text and the typed rows of a sheet in parts. */
export async function emitGrid(
  grid: Grid,
  { sheet, name, progress: [from, to] }: GridOptions,
  context: ExtractionContext,
): Promise<void> {
  const regions = findRegions(grid);
  const locate = (firstRow: number, lastRow: number, { firstColumn, lastColumn }: Region) => {
    const range = `${columnName(firstColumn)}${firstRow + 1}:${columnName(lastColumn)}${lastRow + 1}`;
    return { kind: 'cells', sheet, range } satisfies SourceLocation;
  };

  let previousEnd = 0;
  for (const [index, region] of regions.entries()) {
    const first = region.headerRow ?? region.rows[0] ?? 0;
    const last = region.rows.at(-1) ?? first;
    const introduction = titleSegment(grid, previousEnd, first, sheet);
    previousEnd = last + 1;

    const columns = describeColumns(grid, region);
    const table = {
      name: index === 0 ? name : `${name} (${index + 1})`,
      location: locate(first, last, region),
      columns: columns.map(withoutCells),
      confirmed: true,
    };
    await sendPart(context, {
      progress: from,
      table,
      ...(introduction ? { segments: [introduction] } : {}),
    });

    for (let start = 0; start < region.rows.length; start += rowsInPart) {
      const rowNumbers = region.rows.slice(start, start + rowsInPart);
      const rows: ExtractedRow[] = rowNumbers.map((row, offset) => ({
        sourceRow: row + 1,
        cells: columns.map(({ cells }) => cells[start + offset] ?? null),
      }));
      const done = (index + (start + rowNumbers.length) / region.rows.length) / regions.length;
      await sendPart(context, {
        progress: from + (to - from) * done,
        rows,
        segments: rowSegments(grid, region, columns, rowNumbers, locate),
      });
    }
  }
}

export async function sendPart(
  { emit, signal }: ExtractionContext,
  part: Parameters<ExtractionContext['emit']>[0],
): Promise<void> {
  signal.throwIfAborted();
  await emit(part);
  // Lets a cancellation arrive.
  await new Promise((resolve) => setImmediate(resolve));
}

/** The text above a table, such as its title and notes. */
function titleSegment(
  grid: Grid,
  start: number,
  end: number,
  sheet: string | null,
): ExtractedSegment | undefined {
  const lines: string[] = [];
  let first: number | undefined;
  let last = start;
  let width = 0;
  for (let row = start; row < end; row++) {
    const cells = cellsOf(grid[row]);
    if (cells.length === 0) continue;
    first ??= row;
    last = row;
    width = Math.max(width, (grid[row]?.length ?? 1) - 1);
    lines.push(cells.map(({ text }) => text).join(' | '));
  }
  if (first === undefined) return undefined;
  const range = `A${first + 1}:${columnName(width)}${last + 1}`;
  return { text: lines.join('\n'), location: { kind: 'cells', sheet, range } };
}

/** Blocks of rows that repeat the column names, so that each block can be understood alone. */
function rowSegments(
  grid: Grid,
  region: Region,
  columns: TableColumn[],
  rows: number[],
  locate: (firstRow: number, lastRow: number, region: Region) => SourceLocation,
): ExtractedSegment[] {
  const header =
    region.headerRow === undefined ? [] : [columns.map(({ name }) => name).join(' | ')];
  const segments: ExtractedSegment[] = [];
  let lines: string[] = [];
  let length = 0;
  let first = rows[0] ?? 0;
  let last = first;
  const finish = () => {
    if (lines.length === 0) return;
    const text = [...header, ...lines].join('\n');
    segments.push({ text, location: locate(first, last, region) });
    lines = [];
    length = 0;
  };
  for (const row of rows) {
    const cells = columns.map((_, index) => grid[row]?.[region.firstColumn + index]?.text ?? '');
    const line = cells.join(' | ').slice(0, segmentLength);
    if (lines.length >= rowsInSegment || length + line.length > segmentLength) finish();
    if (lines.length === 0) first = row;
    last = row;
    lines.push(line);
    length += line.length;
  }
  finish();
  return segments;
}
