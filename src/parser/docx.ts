import mammoth from 'mammoth';
import { AppError } from '../shared/errors';
import { checkArchive } from './archive';
import { type Block, emitGroups, groupBlocks } from './blocks';
import { cleanText, type Extractor } from './extractor';

/** The parts of mammoth's document tree that carry text. */
interface WordElement {
  type: string;
  children?: WordElement[];
  value?: string;
  checked?: boolean;
  styleName?: string | null;
  numbering?: { level: string; isOrdered: boolean } | null;
  body?: WordElement[];
  notes?: { resolve: (reference: WordElement) => WordElement | undefined };
}

export const extractDocx: Extractor = async (path, context) => {
  const names = await checkArchive(path);
  if (!names.includes('word/document.xml')) throw new AppError('CONTENT_MISMATCH');

  const blocks = toBlocks(await readWordDocument(path));
  await emitGroups(
    groupBlocks(blocks),
    blocks.length,
    ({ text, first, headings }) => ({
      text,
      location: { kind: 'section', headings, paragraph: first },
    }),
    context,
  );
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

function toBlocks(document: WordElement): Block[] {
  const blocks: Block[] = [];
  const notes: WordElement[] = [];
  const add = (text: string, headingLevel?: number) => {
    if (text.trim() === '') return;
    blocks.push({ text, position: blocks.length + 1, ...(headingLevel ? { headingLevel } : {}) });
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
        notes.push(note);
        return `[${notes.length}]`;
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
        const indent = '  '.repeat(Number(numbering?.level ?? 0));
        add(`${numbering ? `${indent}- ` : ''}${textOf(element)}`, headingLevel(element));
      } else if (element.type === 'table') {
        for (const row of element.children ?? []) {
          add((row.children ?? []).map((cell) => textOf(cell).trim()).join(' | '));
        }
      } else {
        visit(element.children ?? []);
      }
    }
  };
  visit(document.children ?? []);

  if (notes.length > 0) {
    add('Notes', 1);
    // A note can itself contain a reference, so the list may grow.
    for (const [index, { body = [] }] of notes.entries()) {
      add(`[${index + 1}] ${body.map(textOf).join(' ')}`);
    }
  }
  return blocks;
}

function headingLevel({ styleName }: WordElement): number | undefined {
  if (/^title$/i.test(styleName ?? '')) return 1;
  const level = /^heading (\d)$/i.exec(styleName ?? '')?.[1];
  return level ? Number(level) : undefined;
}
