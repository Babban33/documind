import type { SearchResult } from '@shared/domain/search';

export interface PreviewPart {
  text: string;
  isMatch: boolean;
}

const maximumLength = 360;
const lengthBefore = 80;

/** Cuts out the part of a passage with the most matches, and tells which words matched. */
export function previewOf({
  text,
  matches,
}: Pick<SearchResult, 'text' | 'matches'>): PreviewPart[] {
  const { from, to } = choosePart(text, matches);
  const parts: PreviewPart[] = [];
  const add = (part: string, isMatch: boolean) => {
    if (part) parts.push({ text: part, isMatch });
  };
  let position = from;
  if (from > 0) add('… ', false);
  for (const { start, end } of matches) {
    if (start < position || end > to) continue;
    add(text.slice(position, start), false);
    add(text.slice(start, end), true);
    position = end;
  }
  add(text.slice(position, to), false);
  if (to < text.length) add(' …', false);
  return parts;
}

function choosePart(text: string, matches: SearchResult['matches']): { from: number; to: number } {
  if (text.length <= maximumLength) return { from: 0, to: text.length };
  let start = matches[0]?.start ?? 0;
  let most = 0;
  for (const match of matches) {
    const limit = match.start + maximumLength - lengthBefore;
    const count = matches.filter((other) => other.start >= match.start && other.end <= limit);
    if (count.length > most) {
      most = count.length;
      start = match.start;
    }
  }
  // Cuts between words, if there is a space nearby.
  const wanted = Math.min(Math.max(0, start - lengthBefore), text.length - maximumLength);
  const space = wanted === 0 ? -1 : text.slice(wanted, start).search(/\s/);
  const from = space === -1 ? wanted : wanted + space + 1;
  const end = Math.min(text.length, from + maximumLength);
  const lastSpace = end === text.length ? -1 : text.slice(end - 40, end).search(/\s\S*$/);
  return { from, to: lastSpace === -1 ? end : end - 40 + lastSpace };
}
