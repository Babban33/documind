import { and, asc, desc, eq, exists, lt } from 'drizzle-orm';
import type { SourceLocation } from '../../shared/domain/location';
import type { Database } from '../db/database';
import { documents, documentVersions, segments } from '../db/schema';
import { estimateTokens } from '../search/chunker';

const passageSize = 400;

export interface Change {
  kind: 'removed' | 'added';
  text: string;
  location: SourceLocation;
  /** Old and new text of the same place have the same number, which starts with 1. */
  place: number;
}

interface Segment {
  text: string;
  location: SourceLocation;
}

/** The version that is in use, and the closest earlier one that has text. */
export function versionsToCompare(db: Database, documentId: number) {
  const current = db
    .select({ id: documentVersions.id, number: documentVersions.number })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
    .where(eq(documents.id, documentId))
    .get();
  if (!current) return undefined;
  const hasText = exists(
    db.select().from(segments).where(eq(segments.versionId, documentVersions.id)),
  );
  const previous = db
    .select({ id: documentVersions.id, number: documentVersions.number })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        lt(documentVersions.number, current.number),
        hasText,
      ),
    )
    .orderBy(desc(documentVersions.number))
    .get();
  return previous && { previous, current };
}

export function readSegments(db: Database, versionId: number): Segment[] {
  return db
    .select({ text: segments.text, location: segments.location })
    .from(segments)
    .where(eq(segments.versionId, versionId))
    .orderBy(asc(segments.ordinal))
    .all();
}

const normalise = (line: string) => line.replace(/\s+/g, ' ').trim();

function countLines(all: Segment[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { text } of all) {
    for (const line of text.split('\n').map(normalise)) {
      counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Finds the lines that only one of two versions has. Text that only moved is not a change.
 * The result follows the order of the document, with old text before the new text of its place.
 */
export function findChanges(before: Segment[], after: Segment[]): Change[] {
  const added = linesWithout(after, countLines(before));
  const places = linesWithout(before, countLines(after)).map((removed): Place => ({
    removed,
    position: removed.position,
  }));
  for (const lines of added) {
    const distance = (position: number) => Math.abs(position - lines.position);
    const [closest] = places
      .filter((place) => !place.added && distance(place.position) < 1 / Math.max(1, after.length))
      .sort((a, b) => distance(a.position) - distance(b.position));
    if (closest) closest.added = lines;
    else places.push({ added: lines, position: lines.position });
  }
  return places
    .sort((a, b) => a.position - b.position)
    .flatMap(({ removed, added: replacement }, index) => [
      ...(removed ? [toChange('removed', removed, index + 1)] : []),
      ...(replacement ? [toChange('added', replacement, index + 1)] : []),
    ]);
}

interface ChangedLines extends Segment {
  /** Where it is in the document, from 0 to 1. */
  position: number;
}

interface Place {
  removed?: ChangedLines;
  added?: ChangedLines;
  position: number;
}

const toChange = (
  kind: Change['kind'],
  { text, location }: ChangedLines,
  place: number,
): Change => ({ kind, text, location, place });

/** Finds the lines that are not among the others, which are counted down. */
function linesWithout(all: Segment[], others: Map<string, number>): ChangedLines[] {
  const found: ChangedLines[] = [];
  for (const [index, { text, location }] of all.entries()) {
    const lines = text.split('\n');
    const header = location.kind === 'cells' ? lines[0] : undefined;
    let group: { start: number; lines: string[] } | undefined;
    const close = () => {
      if (!group) return;
      const { start, lines: changed } = group;
      group = undefined;
      // Values are only understandable below the names of their columns.
      const content = header !== undefined && start > 0 ? [header, ...changed] : changed;
      found.push({
        text: content.join('\n'),
        location: locate(location, start, changed.length),
        position: (index + start / lines.length) / all.length,
      });
    };
    for (const [number, line] of lines.entries()) {
      const key = normalise(line);
      const left = others.get(key) ?? 0;
      if (key === '') continue;
      if (left > 0) {
        others.set(key, left - 1);
        close();
        continue;
      }
      if (group && estimateTokens([...group.lines, line].join('\n')) > passageSize) close();
      group ??= { start: number, lines: [] };
      group.lines.push(line);
    }
    close();
  }
  return found;
}

/** Only lines have a position inside their segment. */
function locate(location: SourceLocation, start: number, count: number): SourceLocation {
  if (location.kind !== 'lines') return location;
  const first = Math.min(location.end, location.start + start);
  return { ...location, start: first, end: Math.min(location.end, first + count - 1) };
}
