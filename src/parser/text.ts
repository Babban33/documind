import { readFile } from 'node:fs/promises';
import chardet from 'chardet';
import { type Block, emitGroups, groupBlocks } from './blocks';
import { cleanText, type ExtractionContext, type Extractor } from './extractor';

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
  await emitLines(markdownBlocks(toLines(await readFile(path))), context);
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

function markdownBlocks(lines: string[]): Block[] {
  let fence: string | undefined;
  return lines.map((text, index) => {
    const position = index + 1;
    const mark = /^ {0,3}(```+|~~~+)/.exec(text)?.[1];
    if (fence !== undefined) {
      if (mark?.startsWith(fence)) fence = undefined;
      return { text, position };
    }
    if (mark !== undefined) {
      fence = mark;
      return { text, position };
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(text);
    if (heading?.[1] && heading[2]) {
      return { text: heading[2], position, headingLevel: heading[1].length };
    }
    // The other form of heading has a line of = or - under the text.
    const underline = /^ {0,3}(=+|-{2,})\s*$/.exec(lines[index + 1] ?? '')?.[1];
    if (underline && /^ {0,3}[^\s>#*+|-]/.test(text)) {
      return { text: text.trim(), position, headingLevel: underline.startsWith('=') ? 1 : 2 };
    }
    return { text, position };
  });
}
