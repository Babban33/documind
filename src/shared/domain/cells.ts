/** Rows and columns are counted from 0, and the last ones are included. */
export interface CellRange {
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

/** Whether a cell says that it has no value, with a mark such as "-" or "n/a". */
export const isEmptyMark = (text: string) => /^(?:[-–—.]*|n\/?a|nil|none)$/i.test(text.trim());

/** Names a column the way spreadsheet programs do: A to Z, then AA. */
export function columnName(index: number): string {
  const rest = Math.floor(index / 26);
  return (rest > 0 ? columnName(rest - 1) : '') + String.fromCharCode(65 + (index % 26));
}

const columnIndex = (name: string) =>
  [...name].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** Reads a range such as "B2:D10", or a single cell such as "B2". */
export function parseRange(range: string): CellRange | undefined {
  const match = /^([A-Z]+)([0-9]+)(?::([A-Z]+)([0-9]+))?$/.exec(range);
  if (!match) return undefined;
  const [, firstColumn = '', firstRow = '', lastColumn = firstColumn, lastRow = firstRow] = match;
  return {
    firstRow: Number(firstRow) - 1,
    lastRow: Number(lastRow) - 1,
    firstColumn: columnIndex(firstColumn),
    lastColumn: columnIndex(lastColumn),
  };
}
