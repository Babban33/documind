import type { Canvas, Image } from '@napi-rs/canvas';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { DocumentType } from '../shared/domain/documents';
import { AppError } from '../shared/errors';
import type { Grid } from './grid';
import type { Sheet } from './sheet';

export type OpenFile =
  | { kind: 'pdf'; document: PDFDocumentProxy }
  | { kind: 'picture'; picture: Image }
  | { kind: 'sheets'; sheets: { name: string | null; grid: () => Grid }[] };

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

export async function openOnce(path: string, type: DocumentType): Promise<OpenFile> {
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

/** Draws a page of a PDF file, or an image. */
export async function drawFile(file: OpenFile, page: number, width: number): Promise<Canvas> {
  switch (file.kind) {
    case 'pdf':
      return (await import('./pdf')).drawPdfPage(file.document, page, width);
    case 'picture':
      return (await import('./picture')).drawPicture(file.picture, width);
    case 'sheets':
      throw new AppError('INVALID_REQUEST');
  }
}
