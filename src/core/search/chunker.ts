import { createHash } from 'node:crypto';
import type { SourceLocation } from '../../shared/domain/location';

export interface ChunkSource {
  text: string;
  location: SourceLocation;
}

/** A passage of a segment. `start` and `end` are positions in the text of the segment. */
export interface Chunk extends ChunkSource {
  start: number;
  end: number;
  hash: string;
}

interface ChunkLimits {
  /** Estimated tokens in a passage, and how many of them the next passage repeats. */
  size: number;
  overlap: number;
}

const defaultLimits: ChunkLimits = { size: 400, overlap: 60 };
/** From this share of the size, a passage ends with its paragraph. */
const comfortable = 0.6;
/** Rows with their column names stay together up to this many times the size. */
const tableTolerance = 2.5;

/**
 * Estimates the number of tokens without a model, because the passages must not depend on the
 * installed one. Tokenisers divide numbers and wide scripts into single characters.
 */
const tokensInLetter = 0.18;

export function estimateTokens(text: string): number {
  let tokens = 0;
  for (const character of text) {
    if (
      /[\d\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character)
    )
      tokens += 1;
    else if (/[\p{L}\s]/u.test(character)) tokens += tokensInLetter;
    else tokens += 0.6;
  }
  return Math.ceil(tokens);
}

/** What is given to the embedding model: the passage below the headings that explain it. */
export function describePassage({ text, location }: ChunkSource): string {
  const context =
    location.kind === 'cells'
      ? [location.sheet ?? '']
      : 'headings' in location
        ? location.headings
        : [];
  const missing = context.filter((heading) => heading !== '' && !text.includes(heading));
  return missing.length > 0 ? `${missing.join(' > ')}\n${text}` : text;
}

/** Divides a segment into passages. A passage never contains text of two segments. */
export function chunkSegment(segment: ChunkSource, limits = defaultLimits): Chunk[] {
  if (segment.text.trim() === '') return [];
  if (segment.location.kind === 'cells') return chunkTable(segment, limits);
  return ranges(segment.text, limits).map(({ start, end }) =>
    toChunk(segment, segment.text.slice(start, end), start, end),
  );
}

function toChunk(segment: ChunkSource, text: string, start: number, end: number): Chunk {
  const source = { text, location: locate(segment, start, end) };
  const hash = createHash('sha256').update(describePassage(source)).digest('hex');
  return { ...source, start, end, hash };
}

/** Lines have an exact position. For other text, the segment is already the smallest location. */
function locate({ text, location }: ChunkSource, start: number, end: number): SourceLocation {
  if (location.kind !== 'lines') return location;
  const breaksBefore = (position: number) => text.slice(0, position).split('\n').length - 1;
  const first = Math.min(location.end, location.start + breaksBefore(start));
  return {
    ...location,
    start: first,
    end: Math.min(location.end, location.start + breaksBefore(end)),
  };
}

interface Unit {
  start: number;
  end: number;
  tokens: number;
  endsParagraph: boolean;
}

/** Divides text into sentences and lines, and cuts those that are longer than a passage. */
function* units(text: string, size: number): Generator<Unit> {
  const pattern = /[^\n]*?(?:[.!?。！？]["'”’)\]]*(?:\s+|$)|\n\s*|$)/gu;
  let position = 0;
  while (position < text.length) {
    pattern.lastIndex = position;
    const end = position + (pattern.exec(text)?.[0].length || text.length - position);
    const endsParagraph = /\n\s*\n\s*$/.test(text.slice(position, end)) || end === text.length;
    while (position < end) {
      // No passage has more characters than this, so do not read the rest again for each of them.
      let cut = Math.min(end, position + Math.ceil(size / tokensInLetter) + 2);
      let tokens = estimateTokens(text.slice(position, cut));
      while (tokens > size) {
        const middle = position + Math.floor(((cut - position) * size) / tokens);
        const space = text.lastIndexOf(' ', middle);
        cut =
          space > position + (middle - position) / 2 ? space + 1 : Math.max(position + 1, middle);
        // Never divides the two halves of a character such as an emoji.
        if (/[\uDC00-\uDFFF]/.test(text[cut] ?? '')) cut += 1;
        tokens = estimateTokens(text.slice(position, cut));
        if (cut - position <= 2) break;
      }
      yield { start: position, end: cut, tokens, endsParagraph: endsParagraph && cut === end };
      position = cut;
    }
  }
}

function ranges(text: string, { size, overlap }: ChunkLimits): { start: number; end: number }[] {
  const result: { start: number; end: number }[] = [];
  let current: Unit[] = [];
  let tokens = 0;
  /** Units at the start that repeat the end of the previous passage. */
  let repeated = 0;

  const finish = () => {
    const first = current[0];
    const last = current.at(-1);
    if (!first || !last || current.length <= repeated) return;
    const raw = text.slice(first.start, last.end);
    const start = first.start + (raw.length - raw.trimStart().length);
    const end = first.start + raw.trimEnd().length;
    if (end > start) result.push({ start, end });

    const kept: Unit[] = [];
    let keptTokens = 0;
    for (const unit of current.toReversed()) {
      if (keptTokens + unit.tokens > overlap) break;
      kept.unshift(unit);
      keptTokens += unit.tokens;
    }
    current = kept;
    tokens = keptTokens;
    repeated = kept.length;
  };

  for (const unit of units(text, size)) {
    const previous = current.at(-1);
    const isComfortable = tokens >= size * comfortable && previous?.endsParagraph;
    if (tokens + unit.tokens > size || isComfortable) finish();
    // The repeated text must not make the passage too long.
    while (repeated > 0 && tokens + unit.tokens > size) {
      tokens -= current.shift()?.tokens ?? 0;
      repeated -= 1;
    }
    current.push(unit);
    tokens += unit.tokens;
  }
  finish();
  return result;
}

/** Keeps rows whole, and repeats the column names if a block has to be divided. */
function chunkTable(segment: ChunkSource, { size }: ChunkLimits): Chunk[] {
  const { text } = segment;
  if (estimateTokens(text) <= size * tableTolerance) {
    return [toChunk(segment, text, 0, text.length)];
  }
  const headerEnd = text.indexOf('\n') + 1;
  const header = text.slice(0, headerEnd);
  // Very long column names would leave no room for the rows.
  const repeatsHeader = headerEnd > 0 && estimateTokens(header) < size / 2;
  const bodyStart = repeatsHeader ? headerEnd : 0;
  const room = size - (repeatsHeader ? estimateTokens(header) : 0);

  const chunks: Chunk[] = [];
  let start = bodyStart;
  let end = bodyStart;
  let tokens = 0;
  const finish = () => {
    const rows = text.slice(start, end).trimEnd();
    if (rows !== '') {
      const content = repeatsHeader ? header + rows : rows;
      chunks.push(toChunk(segment, content, start, start + rows.length));
    }
    start = end;
    tokens = 0;
  };
  for (const row of units(text.slice(bodyStart).replace(/[.!?。！？]/gu, ' '), room)) {
    if (tokens + row.tokens > room && tokens > 0) finish();
    end = bodyStart + row.end;
    tokens += row.tokens;
  }
  finish();
  return chunks;
}
