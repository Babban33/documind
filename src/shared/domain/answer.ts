import type { Source } from './source';

/*
 * Marks inside the text of an answer. Only the application writes them, after it compared the
 * answer with its sources. The interface shows them as elements.
 */

/** Refers to a citation by its number. */
export const citationMark = (number: number) => `[[${number}]]`;

/**
 * - `interpretation`: the model gave no source for the statement
 * - `unconfirmed`: a number or quotation is not in the source that the model gave
 */
export type StatementMark = 'interpretation' | 'unconfirmed';
export const statementMark = (kind: StatementMark) => `[[${kind}]]`;

/** Finds every mark. The first group is its content. */
export const markPattern = /\[\[(\d+|interpretation|unconfirmed)\]\]/;

/** A passage that an answer refers to. It stays readable after its document was removed. */
export interface Citation extends Source {
  /** Starts with 1 in each answer. */
  number: number;
  /** Text recognition was unsure about this passage. */
  lowConfidence: boolean;
  /** The document has a newer version than the one that was read. */
  isOutdated: boolean;
}
