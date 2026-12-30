import type { ErrorDetails } from '../errors';
import type { CalculatedChart } from './chart-request';
import type { StoredCitation } from './summaries';
import type { Source } from './source';

/** The model finds names. Rules find everything else. */
export const nameKinds = ['person', 'organisation', 'place'] as const;
export type NameKind = (typeof nameKinds)[number];

/** `field`: a value with its name in front, such as "Due date: 1 March" */
export const valueKinds = [
  'field',
  'date',
  'amount',
  'reference',
  'email',
  'phone',
  'url',
  'account',
  ...nameKinds,
] as const;
export type ValueKind = (typeof valueKinds)[number];

export interface DocumentName {
  id: number;
  name: string;
  folderPath: string;
}

/** A value that one or more documents contain. */
export interface FoundValue {
  kind: ValueKind;
  label: string | null;
  value: string;
  /** Identifies the value among those of its kind. */
  key: string;
  documentCount: number;
  passageCount: number;
}

export interface FoundValuesPage {
  /** How many different values there are of each kind. */
  kinds: { kind: ValueKind; count: number }[];
  total: number;
  /** Values in most documents first. */
  items: FoundValue[];
}

/** The search for names in one document. */
export interface NamesState {
  isDone: boolean;
  /** Set while the model is looking for names. From 0 to 1. */
  progress: number | null;
  error: ErrorDetails | null;
  /** A search that was stopped continues where it was. */
  canContinue: boolean;
}

/** How much two documents have in common word for word. */
export interface SharedText {
  first: DocumentName;
  second: DocumentName;
  /** Words of the first document that are also in the second one. */
  words: number;
  /** Parts of each document that are in the other one, from 0 to 1. */
  firstShare: number;
  secondShare: number;
}

export interface SharedTextPage {
  total: number;
  items: SharedText[];
}

/** One passage that is in both documents. */
export interface SharedPassage {
  first: Source;
  second: Source;
  words: number;
}

export interface RelatedDocument extends DocumentName {
  /** Words that both documents use often. */
  terms: string[];
  /** The part of the open document that is also in this one, from 0 to 1. */
  share: number;
  /** The part of this document that is also in the open one. */
  otherShare: number;
}

export interface Topic {
  /** The words that make the group different from the others. */
  terms: string[];
  documents: DocumentName[];
}

export interface Topics {
  /** The topic of most documents first. */
  topics: Topic[];
  /** Documents that have too little in common with any other. */
  others: DocumentName[];
  /** Documents whose words are not counted yet. */
  waiting: number;
}

/** What one document says about one aspect, or null if nothing was found. */
export type StoredFinding = { text: string; source: Omit<StoredCitation, 'number'> } | null;

export interface StoredComparisonRow {
  aspect: string;
  /** One for each document. */
  findings: StoredFinding[];
}

export interface Comparison {
  rows: { aspect: string; findings: ({ text: string; source: Source } | null)[] }[];
  rejected: number;
  modelName: string;
  createdAt: number;
  /** A document has changed since then. */
  isOutdated: boolean;
}

export const mostCompared = 4;

export interface ComparisonState {
  /** In the order of the findings. */
  documents: DocumentName[];
  comparison: Comparison | null;
  progress: number | null;
  error: ErrorDetails | null;
}

/** What code can compare without a model. */
export interface ComparedFacts {
  /** Values that two or more of the documents name in the same way. */
  fields: Comparison['rows'];
  /** The columns that tables of the documents have in common. */
  charts: CalculatedChart[];
  /** One for each pair of documents that have text in common. */
  sharedTexts: SharedText[];
}
