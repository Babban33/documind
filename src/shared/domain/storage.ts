export interface StoredPart {
  /** Bytes on disk. */
  size: number;
  count: number;
}

/** What DocuMind keeps on this computer. */
export interface StorageUse {
  /** The folder that holds everything below. */
  folder: string;
  freeDisk: number;
  /** Copies of the documents as they are now. */
  documents: StoredPart;
  /** Copies of earlier versions. */
  oldVersions: StoredPart;
  /** Earlier versions that no answer, summary or comparison refers to. */
  unusedVersions: StoredPart;
  /** Text, search data and conversations. */
  database: number;
  /** Model files that were copied. */
  models: StoredPart;
  languages: StoredPart;
  /** Copies of the database that were made before updates. */
  updateCopies: StoredPart;
  /** The library that the last restored backup replaced. */
  previous: StoredPart;
}
