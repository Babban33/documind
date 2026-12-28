import { readFile } from 'node:fs/promises';
import chardet from 'chardet';
import { type Block, emitGroups, groupBlocks } from './blocks';
import { cleanText, type ExtractionContext, type Extractor } from './extractor';
import { emitTable, type FoundTable } from './tables';
import { interpret, usesDecimalComma } from './values';

/** Reads text in the encoding that it was written in. */
export function decodeText(content: Buffer): string {
  const [first, second, third] = content;
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(content);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(content);
  if (first === 0xef && second === 0xbb && third === 0xbf) return new TextDecoder().decode(content);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    // Text in any other encoding is almost never valid UTF-8, so guess from the characters.
    const guess = chardet.detect(content.subarray(0, 64 * 1024)) ?? 'windows-1252';
    try {
      return new TextDecoder(guess).decode(content);
    } catch {
      return new TextDecoder('windows-1252').decode(content);
    }
  }
}

const toLines = (content: Buffer) => cleanText(decodeText(content)).split(/\r\n|\r|\n/);

export const extractText: Extractor = async (path, context) => {
  const lines = toLines(await readFile(path));
  const blocks = lines.map((text, index) => ({ text, position: index + 1 }));
  await emitLines(blocks, context);
  return { unitCount: null, pagesToRecognise: [] };
};

/** Keeps the Markdown as it is written. Only the headings are interpreted. */
export const extractMarkdown: Extractor = async (path, context) => {
  const lines = toLines(await readFile(path));
  const blocks = markdownBlocks(lines);
  await emitLines(blocks, context);
  for (const table of markdownTables(blocks)) await emitTable(table, 1, context);
  return { unitCount: null, pagesToRecognise: [] };
};

function emitLines(blocks: Block[], context: ExtractionContext): Promise<void> {
  return emitGroups(
    groupBlocks(blocks),
    blocks.length,
    ({ text, first, last, headings }) => ({
      text,
      location: { kind: 'lines', start: first, end: last, headings },
    }),
    context,
  );
}

interface MarkdownBlock extends Block {
  isCode?: boolean;
}

function markdownBlocks(lines: string[]): MarkdownBlock[] {
  let fence: string | undefined;
  return lines.map((text, index): MarkdownBlock => {
    const position = index + 1;
    const mark = /^ {0,3}(```+|~~~+)/.exec(text)?.[1];
    if (fence !== undefined) {
      if (mark?.startsWith(fence)) fence = undefined;
      return { text, position, isCode: true };
    }
    if (mark !== undefined) {
      fence = mark;
      return { text, position, isCode: true };
    }
    const heading = /^ {0,3}(#{1,6})\s+(\S.*)$/.exec(text);
    if (heading?.[1] && heading[2]) {
      // A heading can also end with these marks, after a space.
      const title = heading[2].trimEnd().replace(/\s#+$/, '').trimEnd();
      return { text: title, position, headingLevel: heading[1].length };
    }
    // The other form of heading has a line of = or - under the text.
    const underline = /^ {0,3}(=+|-{2,})\s*$/.exec(lines[index + 1] ?? '')?.[1];
    if (underline && /^ {0,3}[^\s>#*+|-]/.test(text)) {
      return { text: text.trim(), position, headingLevel: underline.startsWith('=') ? 1 : 2 };
    }
    return { text, position };
  });
}

/** The cells of a table row, without the marks for bold text and code. */
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) =>
      cell
        .replaceAll('\\|', '|')
        .replace(/\*\*|__|`/g, '')
        .trim(),
    );

const isDivider = (line: string) => /^\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?)?$/.test(line.trim());

/** Finds tables by the line of dashes below their column names. */
function* markdownTables(blocks: MarkdownBlock[]): Generator<FoundTable> {
  let headings: { text: string; level: number }[] = [];
  let count = 0;
  for (const [index, { text, position, headingLevel, isCode }] of blocks.entries()) {
    if (headingLevel !== undefined) {
      headings = headings.filter(({ level }) => level < headingLevel);
      headings.push({ text: text.trim(), level: headingLevel });
    }
    const header = blocks[index - 1];
    if (isCode || !header?.text.includes('|') || !isDivider(text)) continue;
    const rows = [header];
    for (const block of blocks.slice(index + 1)) {
      if (!block.text.includes('|')) break;
      rows.push(block);
    }
    const cells = rows.map((row) => cellsOf(row.text));
    const decimalComma = usesDecimalComma(cells.flat());
    count += 1;
    yield {
      name: headings.at(-1)?.text ?? `Table ${count}`,
      location: {
        kind: 'lines',
        start: header.position,
        end: rows.length > 1 ? position + rows.length - 1 : position,
        headings: headings.map((heading) => heading.text),
      },
      confirmed: true,
      grid: cells.map((row) => row.map((cell) => interpret(cell, decimalComma))),
      sources: rows.map((row) => ({ sourceRow: row.position, excerpt: row.text.trim() })),
    };
  }
}
