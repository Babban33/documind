import type { DocumentDetails } from './library';
import type { SourceLocation, TextBox } from './location';

export interface OpenedDocument {
  document: DocumentDetails;
  versionNumber: number;
  /** Whether a newer version replaced this one. */
  isOutdated: boolean;
  /** Changes when the content was read again. */
  revision: string;
  segmentCount: number;
  /** Position of the segment that holds the requested location. */
  targetSegment: number | null;
}

export interface ViewedSegment {
  text: string;
  location: SourceLocation;
}

/** A picture of a page or image, and its text with the place of each piece. */
export interface ViewedPage {
  image: Uint8Array;
  width: number;
  height: number;
  text: string;
  boxes: TextBox[];
}

export interface ViewedCells {
  sheets: string[];
  /** Null for a CSV file. */
  sheet: string | null;
  rowCount: number;
  columnCount: number;
  /** The requested rows, as text in the format of the sheet. */
  rows: string[][];
}

/**
 * Finds a passage in a text. Spaces and line breaks may differ, because layouts place them
 * differently.
 */
export function findPassage(
  text: string,
  passage: string,
): { start: number; end: number } | undefined {
  const words = passage.split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  const exact = text.indexOf(passage.trim());
  if (exact >= 0) return { start: exact, end: exact + passage.trim().length };
  const pattern = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const match = new RegExp(pattern).exec(text);
  return match ? { start: match.index, end: match.index + match[0].length } : undefined;
}
