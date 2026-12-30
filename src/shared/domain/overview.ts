import type { SummaryScope } from './summaries';

/** Something that happened in the library lately. */
export type RecentEvent = { at: number } & (
  | {
      /** `updated`: DocuMind read a new version of documents that it had already. */
      kind: 'added' | 'updated';
      /** Documents that arrived shortly after each other are one event. */
      count: number;
      /** The first of them. */
      documents: { id: number; name: string }[];
    }
  | { kind: 'summary'; scope: SummaryScope; targetId: number; name: string }
  | { kind: 'comparison'; documents: { id: number; name: string }[] }
);

export interface Overview {
  documents: {
    total: number;
    ready: number;
    processing: number;
    failed: number;
    /** Documents whose original file is gone. They are also counted above. */
    missing: number;
  };
  folders: number;
  /** Pages and sheets of the current versions. */
  pages: number;
  /** Newest first. */
  recent: RecentEvent[];
}
