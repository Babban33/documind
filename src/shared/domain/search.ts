import type { DocumentType } from './documents';
import type { SourceLocation } from './location';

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
