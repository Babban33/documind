import type { ErrorDetails } from '../errors';
import type { Citation } from './answer';

/** `change`: what is different between the last two versions of a document */
export const summaryScopes = ['document', 'folder', 'collection', 'change'] as const;
export type SummaryScope = (typeof summaryScopes)[number];

/** Whether it is outdated depends on the library, so it is not stored. */
export type StoredCitation = Omit<Citation, 'isOutdated'>;

export interface Summary {
  /** Markdown with the marks of `domain/answer`. */
  text: string;
  citations: Citation[];
  modelName: string;
  createdAt: number;
  /** For one document, the version that was read. */
  versionNumber: number | null;
  /** The version that a summary of changes compares with. */
  fromVersion: number | null;
  documentCount: number;
  /** Documents that were read, if there are too many to read all. */
  readCount: number;
  /** Only a part of each document was read, because they are long together. */
  isSampled: boolean;
  /** The text reached its longest permitted length. */
  isCut: boolean;
  /** What happened to the documents since, or null if the summary is up to date. */
  outdated: { added: number; changed: number; removed: number } | null;
}

export interface SummaryState {
  /** The name of the document or folder. Empty for the whole library. */
  name: string;
  summary: Summary | null;
  /** Set while a summary is waiting or being written. From 0 to 1. */
  progress: number | null;
  /** Why the last attempt failed. */
  error: ErrorDetails | null;
  /** A stopped summary continues where it was. */
  canContinue: boolean;
  /** Whether the document has an earlier version to compare with. */
  hasChanges: boolean;
}
