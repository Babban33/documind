import type { Canvas, Image } from '@napi-rs/canvas';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ParserService } from '../node-shared/services';
import type { DocumentType } from '../shared/domain/documents';
import { AppError } from '../shared/errors';
import type { Grid } from './grid';
import type { Sheet } from './sheet';

type OpenFile =
  | { kind: 'pdf'; document: PDFDocumentProxy }
  | { kind: 'picture'; picture: Image }
  | { kind: 'sheets'; sheets: { name: string | null; grid: () => Grid }[] };

const imageQuality = 90;

/** Keeps the last file open, because people look at one document for a while. */
let current: { path: string; file: Promise<OpenFile> } | undefined;

async function open(path: string, type: DocumentType): Promise<OpenFile> {
  switch (type) {
    case 'pdf': {
      const { openPdf } = await import('./pdf');
      return { kind: 'pdf', document: await openPdf(path) };
    }
    case 'image': {
      const { openPicture } = await import('./picture');
      return { kind: 'picture', picture: await openPicture(path) };
    }
    case 'xlsx':
    case 'xls': {
      const { openWorkbook } = await import('./sheet');
      return { kind: 'sheets', sheets: (await openWorkbook(path)).map(readOnce) };
    }
    case 'csv': {
      const { readCsv } = await import('./sheet');
      const grid = await readCsv(path);
      return { kind: 'sheets', sheets: [{ name: null, grid: () => grid }] };
    }
    default:
      throw new AppError('INVALID_REQUEST');
  }
}

function readOnce({ name, read }: Sheet) {
  let grid: Grid | undefined;
  return { name, grid: () => (grid ??= read()) };
}

async function openOnce(path: string, type: DocumentType): Promise<OpenFile> {
  if (current?.path !== path) {
    const previous = current?.file;
    current = { path, file: open(path, type) };
    const opened = await previous?.catch(() => undefined);
    if (opened?.kind === 'pdf') await opened.document.loadingTask.destroy();
  }
  try {
    return await current.file;
  } catch (error) {
    current = undefined;
    throw error;
  }
}

export async function drawPage({
  path,
  type,
  page,
  width,
}: ParserService['drawPage']['input']): Promise<ParserService['drawPage']['output']> {
  const file = await openOnce(path, type);
  let canvas: Canvas;
  if (file.kind === 'pdf') {
    canvas = await (await import('./pdf')).drawPdfPage(file.document, page, width);
  } else if (file.kind === 'picture') {
    canvas = (await import('./picture')).drawPicture(file.picture, width);
  } else {
    throw new AppError('INVALID_REQUEST');
  }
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
