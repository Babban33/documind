import type { ParserService } from '../node-shared/services';
import { AppError } from '../shared/errors';
import { drawFile, openOnce } from './open-file';

const imageQuality = 90;

export async function drawPage({
  path,
  type,
  page,
  width,
}: ParserService['drawPage']['input']): Promise<ParserService['drawPage']['output']> {
  const canvas = await drawFile(await openOnce(path, type), page, width);
  return {
    image: await canvas.encode('jpeg', imageQuality),
    width: canvas.width,
    height: canvas.height,
  };
}

export async function readCells({
  path,
  type,
  sheet: name,
  firstRow,
  rowCount,
}: ParserService['readCells']['input']): Promise<ParserService['readCells']['output']> {
  const file = await openOnce(path, type);
  if (file.kind !== 'sheets') throw new AppError('INVALID_REQUEST');
  const sheet = name === undefined ? file.sheets[0] : file.sheets.find((s) => s.name === name);
  if (!sheet) throw new AppError('NOT_FOUND');
  const grid = sheet.grid();
  return {
    sheets: file.sheets.flatMap((item) => item.name ?? []),
    sheet: sheet.name,
    rowCount: grid.length,
    columnCount: grid.reduce((width, row) => Math.max(width, row.length), 0),
    rows: grid
      .slice(firstRow, firstRow + rowCount)
      .map((row) => Array.from(row, (cell) => cell?.text ?? '')),
  };
}
