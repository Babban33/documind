import { z } from 'zod';
import type { ErrorDetails } from '../errors';
import type { Citation } from './answer';
import type { MeaningSearch } from './search';

const ids = z.array(z.number().int().positive()).max(1000);

/** The documents that a conversation is about. Both lists empty means all of them. */
export const chatScopeSchema = z.object({ folderIds: ids, documentIds: ids }).strict();
export type ChatScope = z.infer<typeof chatScopeSchema>;

export const wholeLibrary: ChatScope = { folderIds: [], documentIds: [] };

/**
 * - `writing`: the answer is not finished
 * - `insufficient`: the documents do not contain an answer
 * - `stopped`: the person stopped the answer, or the application was closed
 */
export const messageStatuses = [
  'writing',
  'complete',
  'insufficient',
  'stopped',
  'failed',
] as const;
export type MessageStatus = (typeof messageStatuses)[number];

/** What happens while a person waits for an answer. */
export type AnswerStep =
  'understanding' | 'searching' | 'calculating' | 'loading' | 'reading' | 'writing';

export interface AnswerNotes {
  meaning: MeaningSearch;
  /** Documents that the passages came from, and all that could be used. */
  coverage: { used: number; total: number };
  /** The question was about whole documents, so documents without a passage matter. */
  isOverview: boolean;
  /** The answer reached the longest permitted length. */
  isCut: boolean;
  /** What was asked for but could not be made, because no table has the numbers for it. */
  lacksTable?: 'chart' | 'calculation' | null;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  /** For answers, Markdown with the marks of `domain/answer`. */
  text: string;
  status: MessageStatus;
  /** Set while the answer is being prepared. */
  step: AnswerStep | null;
  error: ErrorDetails | null;
  notes: AnswerNotes | null;
  citations: Citation[];
  /** A2UI messages with charts. Empty if there are none. */
  attachments: unknown[];
}

export interface ConversationItem {
  id: number;
  title: string;
  updatedAt: number;
}

export interface Conversation extends ConversationItem {
  /** Documents and folders that were removed in the meantime are left out. */
  scope: { folders: ScopeItem[]; documents: ScopeItem[] };
  messages: ChatMessage[];
}

export interface ScopeItem {
  id: number;
  name: string;
}
