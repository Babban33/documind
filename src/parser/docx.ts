import mammoth from 'mammoth';
import { AppError } from '../shared/errors';
import { checkArchive } from './archive';
import { type Block, emitGroups, groupBlocks } from './blocks';
import { cleanText, type Extractor } from './extractor';
import { type Grid, maximumColumns } from './grid';
import { emitTable, type FoundTable } from './tables';
import { interpret, usesDecimalComma } from './values';

const titleLength = 100;
/** Enough for more than a thousand pages. It needs about 1 GB of memory. */
const maximumTags = 3_000_000;
/** Word itself has nine levels. */
const deepestList = 8;

/** The parts of mammoth's document tree that carry text. */
interface WordElement {
  type: string;
  children?: WordElement[];
  value?: string;
  checked?: boolean;
  styleName?: string | null;
  numbering?: { level: string; isOrdered: boolean } | null;
  body?: WordElement[];
  colSpan?: number;
  rowSpan?: number;
  notes?: { resolve: (reference: WordElement) => WordElement | undefined };
}

export const extractDocx: Extractor = async (path, context) => {
  const names = await checkArchive(path, maximumTags);
  if (!names.includes('word/document.xml')) throw new AppError('CONTENT_MISMATCH');

  const { blocks, tables } = toBlocks(await readWordDocument(path));
  await emitGroups(
    groupBlocks(blocks),
    blocks.length,
    ({ text, first, headings }) => ({
      text,
      location: { kind: 'section', headings, paragraph: first },
    }),
    context,
  );
  for (const table of tables) await emitTable(table, 1, context);
  return { unitCount: null, pagesToRecognise: [] };
};

/** Uses mammoth as a reader only. Macros, scripts, links and pictures are never opened. */
async function readWordDocument(path: string): Promise<WordElement> {
  let document: WordElement | undefined;
  try {
    await mammoth.convertToHtml(
      { path },
      {
        externalFileAccess: false,
        includeEmbeddedStyleMap: false,
        convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
        transformDocument: (element: WordElement) => {
          document = element;
          // The HTML is not needed, so do not produce any.
          return { ...element, children: [] };
        },
      },
    );
  } catch (error) {
    throw new AppError('FILE_DAMAGED', { cause: error });
  }
  if (!document) throw new AppError('FILE_DAMAGED');
  return document;
}

function toBlocks(document: WordElement): { blocks: Block[]; tables: FoundTable[] } {
  const blocks: Block[] = [];
  const tables: FoundTable[] = [];
  let headings: { text: string; level: number }[] = [];
  /** Every note once, because a note can refer to itself. */
  const notes = new Set<WordElement>();
  const add = (text: string, headingLevel?: number) => {
    if (text.trim() === '') return;
    blocks.push({ text, position: blocks.length + 1, ...(headingLevel ? { headingLevel } : {}) });
    if (!headingLevel) return;
    headings = headings.filter(({ level }) => level < headingLevel);
    headings.push({ text: text.trim(), level: headingLevel });
  };

  const textOf = (element: WordElement): string => {
    switch (element.type) {
      case 'text':
        return cleanText(element.value ?? '');
      case 'tab':
        return '\t';
      case 'break':
        return '\n';
      case 'checkbox':
        return element.checked ? '[x] ' : '[ ] ';
      case 'noteReference': {
        const note = document.notes?.resolve(element);
        if (!note) return '';
        notes.add(note);
        return `[${[...notes].indexOf(note) + 1}]`;
      }
      case 'paragraph':
      case 'tableCell':
        return (element.children ?? []).map(textOf).join(element.type === 'tableCell' ? ' ' : '');
      default:
        return (element.children ?? []).map(textOf).join('');
    }
  };

  const visit = (elements: WordElement[]) => {
    for (const element of elements) {
      if (element.type === 'paragraph') {
        const { numbering } = element;
        const level = Math.min(deepestList, Number(numbering?.level ?? 0) || 0);
        const indent = '  '.repeat(Math.max(0, level));
        add(`${numbering ? `${indent}- ` : ''}${textOf(element)}`, headingLevel(element));
      } else if (element.type === 'table') {
        const above = blocks.at(-1)?.text.trim() ?? '';
        const first = blocks.length + 1;
        const rows = (element.children ?? []).map((row) => row.children ?? []);
        const texts = rows.map((cells) => cells.map((cell) => textOf(cell).trim()));
        const sources = texts.map((cells) => {
          const text = cells.join(' | ');
          add(text);
          return { sourceRow: blocks.length, excerpt: text.trim() };
        });
        const isTitle = above !== '' && above.length <= titleLength && !/[.,;]$/.test(above);
        tables.push({
          name: isTitle ? above.replace(/:$/, '') : `Table ${tables.length + 1}`,
          location: {
            kind: 'section',
            headings: headings.map(({ text }) => text),
            paragraph: first,
          },
          confirmed: true,
          grid: toGrid(rows, texts),
          sources,
        });
      } else {
        visit(element.children ?? []);
      }
    }
  };
  visit(document.children ?? []);

  if (notes.size > 0) {
    add('Notes', 1);
    // A note can itself contain a reference, so the list may grow.
    let number = 0;
    for (const { body = [] } of notes) {
      number += 1;
      add(`[${number}] ${body.map(textOf).join(' ')}`);
    }
  }
  return { blocks, tables };
}

/** Places the cells in their columns. A cell can cover several columns and rows. */
function toGrid(rows: WordElement[][], texts: string[][]): Grid {
  const decimalComma = usesDecimalComma(texts.flat());
  const grid: Grid = rows.map(() => []);
  const taken = rows.map(() => new Set<number>());
  for (const [row, cells] of rows.entries()) {
    let column = 0;
    for (const [index, { colSpan = 1, rowSpan = 1 }] of cells.entries()) {
      while (taken[row]?.has(column)) column++;
      if (column >= maximumColumns) break;
      const width = Math.min(colSpan, maximumColumns - column);
      const value = interpret(texts[row]?.[index] ?? '', decimalComma);
      for (let down = row; down < Math.min(rows.length, row + rowSpan); down++) {
        // The value of a tall cell belongs to all of its rows.
        const target = (grid[down] ??= []);
        target[column] = value;
        for (let offset = 0; offset < width; offset++) taken[down]?.add(column + offset);
      }
      column += width;
    }
  }
  // Fills gaps, because a grid has no missing places.
  return grid.map((cells) => Array.from(cells));
}

function headingLevel({ styleName }: WordElement): number | undefined {
  if (/^title$/i.test(styleName ?? '')) return 1;
  const level = /^heading (\d)$/i.exec(styleName ?? '')?.[1];
  return level ? Number(level) : undefined;
}
