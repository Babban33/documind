import type { DocumentType } from './documents';
import type { SourceLocation } from './location';

/** By words and by meaning together, or only one of them. */
export const searchModes = ['hybrid', 'keyword', 'semantic'] as const;
export type SearchMode = (typeof searchModes)[number];

export interface SearchResult {
  chunkId: number;
  documentId: number;
  documentName: string;
  type: DocumentType;
  folderPath: string;
  versionNumber: number;
  location: SourceLocation;
  text: string;
  /** Ranges of the text that match a word of the query. */
  matches: { start: number; end: number }[];
}

/**
 * Whether the results include passages that were found by their meaning.
 * - `skipped`: not asked for, or the query has a phrase that must appear exactly
 * - `incomplete`: some passages could not be compared yet
 * - `unavailable`: there is no embedding model
 */
export type MeaningSearch = 'used' | 'skipped' | 'incomplete' | 'unavailable' | 'failed';

export interface SearchResponse {
  /** Best first. */
  results: SearchResult[];
  meaning: MeaningSearch;
}
