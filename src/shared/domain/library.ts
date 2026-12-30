import { z } from 'zod';
import type { ErrorDetails } from '../errors';
import { type DocumentStatus, documentTypes, type DocumentType } from './documents';

export interface FolderItem {
  id: number;
  parentId: number | null;
  name: string;
  /** Documents in this folder and the folders inside it. */
  total: number;
  ready: number;
  failed: number;
  /** Whether changes are noticed while the application runs. */
  watched: boolean;
}

export interface DocumentItem {
  id: number;
  name: string;
  type: DocumentType;
  folderId: number | null;
  /** Names of the folders from the outermost to the innermost, joined with a slash. */
  folderPath: string;
  status: DocumentStatus;
  error: ErrorDetails | null;
  size: number;
  modifiedAt: number;
  addedAt: number;
  /** Zero until the first version is stored. */
  versionNumber: number;
  sourceMissing: boolean;
}

export interface DocumentDetails extends DocumentItem {
  sourcePath: string;
  /** Pages or sheets, if the type has them. */
  unitCount: number | null;
  characterCount: number | null;
  /** Average certainty of text recognition from 0 to 100, if it was used. */
  ocrConfidence: number | null;
  tableCount: number;
}

/** Groups of statuses that make sense to a person. */
export const statusFilters = ['ready', 'processing', 'failed', 'missing'] as const;

export const documentFilterSchema = z
  .object({
    /** Also includes the folders inside it. */
    folderId: z.number().int().optional(),
    name: z.string().max(200).optional(),
    types: z.array(z.enum(documentTypes)).optional(),
    status: z.enum(statusFilters).optional(),
    /** When the file was last changed, in milliseconds since 1970. Both ends are included. */
    modifiedFrom: z.number().optional(),
    modifiedTo: z.number().optional(),
    documentIds: z.array(z.number().int()).max(1000).optional(),
  })
  .strict();
export type DocumentFilter = z.infer<typeof documentFilterSchema>;

export interface DocumentPage {
  total: number;
  items: DocumentItem[];
}

export interface ImportResult {
  added: number;
  folders: number;
  rejected: number;
}

export interface ImportIssue {
  id: number;
  name: string;
  /** The folder that holds the file. */
  location: string;
  error: ErrorDetails;
  relatedName: string | null;
}

export interface Activity {
  /** Work in progress. The progress is from 0 to 1. */
  running: { id: number; kind: string; name: string; progress: number }[];
  waiting: number;
  issues: number;
}
