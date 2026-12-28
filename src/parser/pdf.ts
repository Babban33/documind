import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { type Canvas, createCanvas } from '@napi-rs/canvas';
import {
  getDocument,
  OPS,
  type PDFDocumentProxy,
  type PDFPageProxy,
  Util,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { ExtractedSegment } from '../shared/domain/extraction';
import type { TextBox } from '../shared/domain/location';
import { AppError } from '../shared/errors';
import { cleanText, type Extractor } from './extractor';
import { findLayoutTables, type LayoutTable } from './layout-tables';
import { maximumPicturePixels } from './picture';
import { emitTable } from './tables';

const maximumPages = 5000;
/** Fewer characters than this on a page with an image usually means a scan with a page number. */
const minimumCharacters = 16;
const imageOperations = new Set([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintImageMaskXObject,
]);

const packageFolder = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const resource = (name: string) => `${join(packageFolder, name)}/`;

/** Opens a PDF without running scripts and without loading anything from outside the file. */
export async function openPdf(path: string): Promise<PDFDocumentProxy> {
  try {
    return await getDocument({
      data: new Uint8Array(await readFile(path)),
      cMapUrl: resource('cmaps'),
      cMapPacked: true,
      standardFontDataUrl: resource('standard_fonts'),
      wasmUrl: resource('wasm'),
      iccUrl: resource('iccs'),
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
      verbosity: 0,
      // Larger pictures are left out. A small file can describe one that would fill the memory.
      maxImageSize: maximumPicturePixels,
    }).promise;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new AppError('FILE_ENCRYPTED');
    }
    throw new AppError('FILE_DAMAGED', { cause: error });
  }
}

export const extractPdf: Extractor = async (path, context) => {
  const { emit, signal } = context;
  const document = await openPdf(path);
  try {
    const { numPages } = document;
    if (numPages > maximumPages) throw new AppError('TOO_MANY_PAGES');

    const pagesToRecognise: number[] = [];
    let unreadable = 0;
    for (let number = 1; number <= numPages; number++) {
      signal.throwIfAborted();
      const location = { kind: 'page' as const, page: number };
      let segment: ExtractedSegment = { text: '', location };
      let tables: LayoutTable[] = [];
      try {
        const page = await document.getPage(number);
        const { text, boxes, ratio } = await readPage(page);
        segment = { text, location, boxes };
        if (isMeaningless(text) || (isTooShort(text) && (await hasImage(page)))) {
          pagesToRecognise.push(number);
        } else {
          tables = findLayoutTables(text, boxes, ratio);
        }
        page.cleanup();
      } catch {
        // One damaged page must not hide the others.
        unreadable += 1;
      }
      // Pages without text are kept, so that the viewer and text recognition know about them.
      await emit({ progress: number / numPages, segments: [segment] });
      for (const { title, grid, excerpts } of tables) {
        const name = title ?? `Table on page ${number}`;
        const sources = excerpts.map((excerpt) => ({ sourceRow: null, excerpt }));
        const table = { name, location, grid, sources, confirmed: false };
        await emitTable(table, number / numPages, context);
      }
    }
    if (unreadable === numPages) throw new AppError('FILE_DAMAGED');
    return { unitCount: numPages, pagesToRecognise };
  } finally {
    await document.loadingTask.destroy();
  }
};

const maximumPixels = 16_000_000;

/** Draws a page with the given width in pixels, or less if the page is extremely long. */
export async function drawPdfPage(
  document: PDFDocumentProxy,
  pageNumber: number,
  width: number,
): Promise<Canvas> {
  if (pageNumber > document.numPages) throw new AppError('NOT_FOUND');
  const page = await document.getPage(pageNumber);
  const { width: pageWidth, height: pageHeight } = page.getViewport({ scale: 1 });
  const scale = Math.min(width / pageWidth, Math.sqrt(maximumPixels / (pageWidth * pageHeight)));
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(
    Math.max(1, Math.floor(viewport.width)),
    Math.max(1, Math.floor(viewport.height)),
  );
  // The library offers the part of a browser canvas that pdf.js uses.
  await page.render({ canvas: canvas as never, viewport }).promise;
  page.cleanup();
  return canvas;
}

const withoutSpaces = (text: string) => text.replace(/\s/g, '');

export const isTooShort = (text: string) => withoutSpaces(text).length < minimumCharacters;

/** Some fonts have no information about the characters that their shapes stand for. */
export function isMeaningless(text: string): boolean {
  const characters = withoutSpaces(text);
  const unknown = characters.match(/[\ufffd\ue000-\uf8ff]/g)?.length ?? 0;
  return characters.length > 0 && unknown / characters.length >= 0.3;
}

async function hasImage(page: PDFPageProxy): Promise<boolean> {
  const { fnArray } = await page.getOperatorList();
  return fnArray.some((operation) => imageOperations.has(operation));
}

/** Joins the pieces of a page in the order of the file, and notes where each one is. */
async function readPage(
  page: PDFPageProxy,
): Promise<{ text: string; boxes: TextBox[]; ratio: number }> {
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent({ includeMarkedContent: false });
  const boxes: TextBox[] = [];
  let text = '';
  let previous: { bottom: number; height: number } | undefined;

  for (const item of items as TextItem[]) {
    const content = cleanText(item.str);
    if (content.trim() !== '') {
      const box = boxOf(item, viewport);
      // A gap larger than a normal line separates paragraphs.
      const gap = previous ? box.y - previous.bottom : 0;
      if (previous && gap > previous.height * 0.9 && text.endsWith('\n')) text += '\n';
      previous = { bottom: box.y + box.height, height: box.height };
      // A damaged font or matrix can give numbers that are no positions.
      if ([box.x, box.y, box.width, box.height].every(Number.isFinite)) {
        boxes.push({ start: text.length, end: text.length + content.length, ...box });
      }
    }
    text += content;
    if (item.hasEOL) text += '\n';
  }
  return { text: text.trimEnd(), boxes, ratio: viewport.height / viewport.width };
}

/** The rectangle around a piece of text, also when the text or the page is turned. */
function boxOf(item: TextItem, viewport: { width: number; height: number; transform: number[] }) {
  const matrix = Util.transform(viewport.transform, item.transform) as number[];
  const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = matrix;
  const along = Math.hypot(a, b) || 1;
  // Letters such as "g" reach below the line that the text stands on.
  const corners = [0, item.width].flatMap((distance) =>
    [-0.2, 0.9].map((rise) => [
      x + (a / along) * distance + c * rise,
      y + (b / along) * distance + d * rise,
    ]),
  );
  const horizontal = corners.map(([value = 0]) => value);
  const vertical = corners.map(([, value = 0]) => value);
  const left = Math.min(...horizontal);
  const top = Math.min(...vertical);
  return {
    x: left / viewport.width,
    y: top / viewport.height,
    width: (Math.max(...horizontal) - left) / viewport.width,
    height: (Math.max(...vertical) - top) / viewport.height,
  };
}
