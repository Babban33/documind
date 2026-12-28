import type { ErrorDetails } from '../errors';

/** What is known about a backup before it is restored. */
export interface BackupDetails {
  createdAt: number;
  documentCount: number;
  /** Bytes. */
  size: number;
}

export interface BackupState {
  /** From 0 to 1, while a backup is being made or waits for other work. */
  progress: number | null;
  /** The last backup that was finished. */
  last: {
    createdAt: number;
    folder: string;
    /** Stored files that were damaged or missing, so that the backup does not have them. */
    missing: number;
  } | null;
  /** Why the newest backup failed. */
  error: ErrorDetails | null;
}
