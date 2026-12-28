import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';
import { read, set_cptable, SSF, utils, type CellObject, type WorkSheet } from 'xlsx';
import * as codePages from 'xlsx/dist/cpexcel.full.mjs';
import { AppError } from '../shared/errors';
import { checkArchive } from './archive';
import { cleanText, type Extractor } from './extractor';
import { emitGrid, type Grid, maximumColumns } from './grid';
import { decodeText } from './text';
import { type GridCell, interpret } from './values';

// Old XLS files use one character table for each language.
set_cptable(codePages);

/** Enough for about three million cells. */
const maximumTags = 12_000_000;
/** The most rows that a spreadsheet program can store. */
const maximumRows = 1_048_576;
/** Merged areas can name far more cells than the file has. */
const maximumMergedCells = 1_000_000;

/** The library ships no types for its number formats. */
const formats = SSF as {
  is_date: (format: string) => boolean;
  parse_date_code: (value: number, options: { date1904: boolean }) => DateParts | null;
};
interface DateParts {
  y: number;
  m: number;
  d: number;
  H: number;
  M: number;
  S: number;
}

export interface Sheet {
  /** A CSV file has no sheet name. */
  name: string | null;
  /** Reads the cells. An empty sheet has none. */
  read: () => Grid;
}

/** Reads the values that the spreadsheet program stored. Formulas are never calculated. */
export async function openWorkbook(path: string): Promise<Sheet[]> {
  const content = await readFile(path);
  if (content.subarray(0, 2).toString('latin1') === 'PK') {
    const names = await checkArchive(path, maximumTags);
    if (!names.includes('xl/workbook.xml')) throw new AppError('CONTENT_MISMATCH');
  }

  let workbook;
  try {
    workbook = read(content, {
      type: 'buffer',
      dense: true,
      cellFormula: false,
      cellHTML: false,
      cellNF: true,
      bookVBA: false,
    });
  } catch (error) {
    const isProtected = error instanceof Error && /password|encrypt/i.test(error.message);
    throw new AppError(isProtected ? 'FILE_ENCRYPTED' : 'FILE_DAMAGED', { cause: error });
  }

  const usesDates1904 = workbook.Workbook?.WBProps?.date1904 ?? false;
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    return { name, read: () => (sheet?.['!ref'] ? sheetGrid(sheet, usesDates1904) : []) };
  });
}

export const extractWorkbook: Extractor = async (path, context) => {
  const sheets = await openWorkbook(path);
  for (const [index, { name, read: readSheet }] of sheets.entries()) {
    await emitGrid(
      readSheet(),
      {
        sheet: name,
        name: name ?? context.name,
        progress: [index / sheets.length, (index + 1) / sheets.length],
      },
      context,
    );
  }
  await context.emit({ progress: 1 });
  return { unitCount: sheets.length, pagesToRecognise: [] };
};

function sheetGrid(sheet: WorkSheet, usesDates1904: boolean): Grid {
  const rows = (sheet as { '!data'?: (CellObject | undefined)[][] })['!data'] ?? [];
  const grid: Grid = Array.from(rows.slice(0, maximumRows), (row) =>
    Array.from(row?.slice(0, maximumColumns) ?? [], (cell) => toCell(cell, usesDates1904)),
  );
  let merged = 0;
  // The value of a merged area belongs to all of its rows and columns.
  for (const { s: start, e: end } of sheet['!merges'] ?? []) {
    const value = grid[start.r]?.[start.c];
    if (!value) continue;
    merged +=
      (Math.min(end.r, grid.length) - start.r) * (Math.min(end.c, maximumColumns) - start.c);
    if (merged > maximumMergedCells) break;
    for (let row = start.r; row <= Math.min(end.r, grid.length - 1); row++) {
      const cells = (grid[row] ??= []);
      // Repeating a title across its columns would make it look like column names.
      const lastColumn = start.r === end.r ? start.c : Math.min(end.c, maximumColumns - 1);
      for (let column = start.c; column <= lastColumn; column++) cells[column] ??= value;
    }
  }
  return grid;
}

function toCell(cell: CellObject | undefined, usesDates1904: boolean): GridCell | undefined {
  if (!cell || cell.v === undefined || cell.t === 'z') return undefined;
  const text = cleanText(cell.w ?? utils.format_cell(cell)).trim();
  if (cell.t === 'b') return { value: cell.v === true, text, type: 'boolean' };
  if (cell.t === 'n' && typeof cell.v === 'number') {
    const format = typeof cell.z === 'string' ? cell.z : '';
    if (formats.is_date(format)) {
      const value = toIsoDate(cell.v, usesDates1904);
      return value ? { value, text, type: 'date' } : { value: text, text, type: 'text' };
    }
    if (format.includes('%')) {
      // People read and write 12%, but the file stores 0.12.
      return { value: Number((cell.v * 100).toPrecision(12)), text, type: 'number', unit: '%' };
    }
    const unit = /[$€£¥₹]/.exec(format.replace(/\[\$-[^\]]*\]/g, ''))?.[0];
    return { value: cell.v, text, type: 'number', ...(unit ? { unit } : {}) };
  }
  // Text, and errors such as #DIV/0!
  return text === '' ? undefined : { value: text, text, type: 'text' };
}

/** Converts a day number without using the time zone of the computer. */
function toIsoDate(value: number, date1904: boolean): string | undefined {
  const parts = formats.parse_date_code(value, { date1904 });
  if (!parts) return undefined;
  const pad = (part: number, length = 2) => String(Math.floor(part)).padStart(length, '0');
  const time = `${pad(parts.H)}:${pad(parts.M)}:${pad(parts.S)}`;
  if (value < 1) return time;
  const date = `${pad(parts.y, 4)}-${pad(parts.m)}-${pad(parts.d)}`;
  return time === '00:00:00' ? date : `${date}T${time}`;
}

/** Chooses the mark that divides most lines into as many values as the first line. */
function findDelimiter(text: string): string {
  let best = { delimiter: ',', share: 0, width: 1 };
  for (const delimiter of [',', ';', '\t', '|']) {
    const { data } = Papa.parse<string[]>(text, { delimiter, preview: 50, skipEmptyLines: true });
    const width = data[0]?.length ?? 0;
    const share = data.filter((row) => row.length === width).length / Math.max(1, data.length);
    const isBetter = share > best.share || (share === best.share && width > best.width);
    if (width > 1 && isBetter) best = { delimiter, share, width };
  }
  return best.delimiter;
}

export async function readCsv(path: string): Promise<Grid> {
  const text = cleanText(decodeText(await readFile(path)));
  const delimiter = findDelimiter(text);
  // A damaged line is kept as it is. The other lines are not affected.
  const { data } = Papa.parse<string[]>(text.trimEnd(), { delimiter });
  const decimalComma =
    delimiter === ';' && /(^|;)[^\S\n]*-?\d{1,3}(\.\d{3})*,\d+[^\S\n]*(;|$)/m.test(text);
  return data.map((row) =>
    row.slice(0, maximumColumns).map((value) => interpret(value, decimalComma)),
  );
}

export const extractCsv: Extractor = async (path, context) => {
  const grid = await readCsv(path);
  await emitGrid(grid, { sheet: null, name: context.name, progress: [0, 1] }, context);
  await context.emit({ progress: 1 });
  return { unitCount: null, pagesToRecognise: [] };
};
