import type { TextBox } from '../shared/domain/location';
import type { Grid } from './grid';
import { interpret, usesDecimalComma } from './values';

interface Piece {
  text: string;
  left: number;
  right: number;
}

interface Line {
  cells: Piece[];
  top: number;
  bottom: number;
}

export interface LayoutTable {
  /** The line above the table, if it looks like a title. */
  title: string | undefined;
  grid: Grid;
  /** The text of each row, as it is on the page. */
  excerpts: string[];
}

const minimumRows = 3;
/** Pieces of text with a larger gap than this share of their height are different cells. */
const cellGap = 0.8;
/** Share of the values in a column that must be numbers or dates. */
const valueShare = 0.6;
const titleLength = 100;

/** Joins the pieces of a page to lines, and the lines to cells where there are wide gaps. */
function toLines(text: string, boxes: TextBox[], ratio: number): Line[] {
  const pieces = boxes.flatMap(({ start, end, x, y, width, height }) =>
    // Some programs write a whole row as one text with many spaces.
    [...text.slice(start, end).matchAll(/\S+(?:\s\S+)*/g)].map((match) => {
      const length = Math.max(1, end - start);
      const left = x + (width * match.index) / length;
      return {
        text: match[0],
        left,
        right: left + (width * match[0].length) / length,
        top: y,
        bottom: y + height,
      };
    }),
  );
  pieces.sort((a, b) => a.top + a.bottom - b.top - b.bottom || a.left - b.left);

  const lines: (typeof pieces)[] = [];
  for (const piece of pieces) {
    const line = lines.at(-1);
    const reference = line?.[0];
    const middle = (piece.top + piece.bottom) / 2;
    if (line && reference && middle < reference.bottom && middle > reference.top) line.push(piece);
    else lines.push([piece]);
  }

  return lines.map((line) => {
    line.sort((a, b) => a.left - b.left);
    const height = Math.max(...line.map(({ top, bottom }) => bottom - top));
    const cells: Piece[] = [];
    for (const { text: part, left, right } of line) {
      const cell = cells.at(-1);
      // Widths are shares of the page width, and heights are shares of its height.
      const gap = cell ? (left - cell.right) / (height * ratio) : Infinity;
      if (!cell || gap > cellGap) {
        cells.push({ text: part, left, right });
        continue;
      }
      cell.text += gap > 0.1 ? ` ${part}` : part;
      cell.right = Math.max(cell.right, right);
    }
    return {
      cells,
      top: Math.min(...line.map(({ top }) => top)),
      bottom: Math.max(...line.map(({ bottom }) => bottom)),
    };
  });
}

/** The horizontal ranges that the cells of the rows share. */
function findColumns(lines: Line[]): Omit<Piece, 'text'>[] {
  const ranges = lines
    .flatMap(({ cells }) => cells.map(({ left, right }) => ({ left, right })))
    .sort((a, b) => a.left - b.left);
  const columns: Omit<Piece, 'text'>[] = [];
  for (const { left, right } of ranges) {
    const column = columns.at(-1);
    if (column && left < column.right) column.right = Math.max(column.right, right);
    else columns.push({ left, right });
  }
  return columns;
}

const isValue = (text: string) => {
  const type = interpret(text)?.type;
  return type === 'number' || type === 'date';
};

/**
 * Finds tables with numbers or dates from the places of the texts on a page. This is a guess, so
 * the user has to confirm each table. The ratio is the height of the page divided by its width.
 */
export function findLayoutTables(text: string, boxes: TextBox[], ratio: number): LayoutTable[] {
  const lines = toLines(text, boxes, ratio);
  const tables: LayoutTable[] = [];
  for (let start = 0; start < lines.length; start++) {
    let end = start;
    while (belongsToTable(lines, start, end)) end++;
    // A text below the table, such as a note, is not part of it.
    while (end > start && (lines[end - 1]?.cells.length ?? 0) < 2) end--;
    if (end - start < minimumRows) continue;
    const table = toTable(lines.slice(start, end));
    if (!table) continue;
    const above = lines[start - 1];
    const title = above?.cells.length === 1 ? above.cells[0]?.text : undefined;
    const isTitle = title !== undefined && title.length <= titleLength && !/[.,;]$/.test(title);
    tables.push({ ...table, title: isTitle ? title.replace(/:$/, '') : undefined });
    start = end - 1;
  }
  return tables;
}

function belongsToTable(lines: Line[], start: number, index: number): boolean {
  const line = lines[index];
  const previous = lines[index - 1];
  if (!line) return false;
  if (index === start || !previous) return line.cells.length >= 2;
  const height = previous.bottom - previous.top;
  if (line.top - previous.bottom > height * 2) return false;
  // A single cell between rows is a label for the rows below it.
  return line.cells.length >= 2 || (previous.cells.length >= 2 && isRow(lines[index + 1]));
}

const isRow = (line: Line | undefined) => (line?.cells.length ?? 0) >= 2;

/** A row of dots leads to the page number in a table of contents. */
const hasLeader = ({ cells }: Line) => cells.some(({ text }) => /(?:\.\s?){4,}/.test(text));

function toTable(lines: Line[]): Pick<LayoutTable, 'grid' | 'excerpts'> | undefined {
  if (lines.filter(hasLeader).length * 2 >= lines.length) return undefined;
  // Titles over several columns would join them, so only rows with values decide.
  const rows = lines.filter(({ cells }) => cells.some(({ text }) => isValue(text)));
  const columns = findColumns(rows);
  if (rows.length < 2 || columns.length < 2) return undefined;

  const texts = lines.map(({ cells }) => {
    const row: (string | undefined)[] = [];
    for (const { text, left, right } of cells) {
      const middle = (left + right) / 2;
      const distances = columns.map((column) =>
        Math.max(0, column.left - middle, middle - column.right),
      );
      const column = distances.indexOf(Math.min(...distances));
      row[column] = row[column] === undefined ? text : `${row[column]} ${text}`;
    }
    return Array.from(columns, (_, column) => row[column]);
  });

  // Two columns of plain text next to each other are not a table.
  const hasValues = columns.some((_, column) => {
    const present = texts.map((row) => row[column]).filter((text) => text !== undefined);
    const values = present.filter(isValue).length;
    return values >= 2 && values >= (present.length - 1) * valueShare;
  });
  if (!hasValues) return undefined;
  const decimalComma = usesDecimalComma(texts.flat());
  return {
    grid: texts.map((row) =>
      row.map((text) => (text === undefined ? undefined : interpret(text, decimalComma))),
    ),
    excerpts: lines.map(({ cells }) => cells.map(({ text }) => text).join(' ')),
  };
}
