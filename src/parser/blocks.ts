import type { ExtractedSegment } from '../shared/domain/extraction';
import type { ExtractionContext } from './extractor';

/** A paragraph or line. Its position is counted from 1. */
export interface Block {
  text: string;
  position: number;
  /** From 1 for the highest heading. */
  headingLevel?: number;
}

export interface BlockGroup {
  text: string;
  first: number;
  last: number;
  /** The headings above this text, from the highest to the nearest. */
  headings: string[];
}

const lengthLimit = 2000;
/** From this share of the limit, a group ends at the next empty line. */
const comfortable = 0.6;
const segmentsInPart = 50;

/** Cuts text at spaces, and in the middle of a word only if there is no space. */
function* cut(text: string, limit: number): Generator<string> {
  let rest = text;
  while (rest.length > limit) {
    const space = rest.lastIndexOf(' ', limit);
    const end = space > limit / 2 ? space : limit;
    yield rest.slice(0, end);
    rest = rest.slice(end).trimStart();
  }
  yield rest;
}

/** Joins blocks into pieces that are short enough to cite, and never mixes sections. */
export function* groupBlocks(blocks: Iterable<Block>, limit = lengthLimit): Generator<BlockGroup> {
  let headings: { text: string; level: number }[] = [];
  let lines: string[] = [];
  let length = 0;
  let first = 0;
  let last = 0;
  let onlyHeadings = true;

  const finish = (): BlockGroup | undefined => {
    const text = lines.join('\n').trimEnd();
    lines = [];
    length = 0;
    onlyHeadings = true;
    return text === ''
      ? undefined
      : { text, first, last, headings: headings.map((heading) => heading.text) };
  };

  for (const { text, position, headingLevel } of blocks) {
    const isEmpty = text.trim() === '';
    const startsSection = headingLevel !== undefined && !onlyHeadings;
    const isFull = length + text.length > limit && length > 0;
    if (startsSection || isFull || (isEmpty && length > limit * comfortable)) {
      const group = finish();
      if (group) yield group;
    }
    if (headingLevel !== undefined) {
      headings = headings.filter(({ level }) => level < headingLevel);
      headings.push({ text: text.trim(), level: headingLevel });
    } else if (!isEmpty) {
      onlyHeadings = false;
    }
    if (isEmpty) {
      if (lines.length > 0) lines.push('');
      continue;
    }

    const pieces = [...cut(text, limit)];
    for (const [index, piece] of pieces.entries()) {
      if (lines.length === 0) first = position;
      last = position;
      lines.push(piece);
      length += piece.length + 1;
      if (index < pieces.length - 1) {
        const group = finish();
        if (group) yield group;
        onlyHeadings = false;
      }
    }
  }
  const group = finish();
  if (group) yield group;
}

/** Sends segments in parts, with progress measured by position. */
export async function emitGroups(
  groups: Iterable<BlockGroup>,
  total: number,
  toSegment: (group: BlockGroup) => ExtractedSegment,
  { emit, signal }: ExtractionContext,
): Promise<void> {
  let segments: ExtractedSegment[] = [];
  for (const group of groups) {
    segments.push(toSegment(group));
    if (segments.length < segmentsInPart) continue;
    signal.throwIfAborted();
    await emit({ progress: group.last / total, segments });
    segments = [];
    // Lets a cancellation arrive.
    await new Promise((resolve) => setImmediate(resolve));
  }
  await emit({ progress: 1, segments });
}
