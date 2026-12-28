import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { type Citation, markPattern } from '../../shared/domain/answer';
import type {
  AnswerStep,
  ChatMessage,
  ChatScope,
  Conversation,
  ConversationItem,
  MessageStatus,
} from '../../shared/domain/chat';
import { AppError, describeError } from '../../shared/errors';
import { isCancellation } from '../../node-shared/rpc';
import type { Database } from '../db/database';
import { conversations, documents, folders, messages } from '../db/schema';
import type { Library } from '../library/library';
import type { Answering } from './answering';
import { loadCitations, saveCitations } from './citation-store';
import type { CheckedAnswer } from './citations';
import type { Exchange } from './prompts';

interface ConversationsOptions {
  db: Database;
  library: Pick<Library, 'documentIds'>;
  answering: Pick<Answering, 'ask'>;
  /** Called often while an answer is written. */
  onProgress: (conversationId: number, message: ChatMessage) => void;
  /** Called when something was stored. */
  onChanged: () => void;
  onUnexpectedError: (error: unknown) => void;
}

interface Running {
  messageId: number;
  controller: AbortController;
  step: AnswerStep;
  answer: CheckedAnswer;
  finished: Promise<void>;
}

export interface NewQuestion {
  /** Starts a new conversation if this is missing. */
  conversationId?: number | undefined;
  text: string;
  scope: ChatScope;
}

const longestTitle = 80;
const nothing: CheckedAnswer = { text: '', cited: [] };

/** Keeps the conversations and writes their answers. An answer continues without its page. */
export class Conversations {
  readonly #options: ConversationsOptions;
  readonly #running = new Map<number, Running>();

  constructor(options: ConversationsOptions) {
    this.#options = options;
    // The application was closed while it wrote these.
    options.db
      .update(messages)
      .set({ status: 'stopped' })
      .where(eq(messages.status, 'writing'))
      .run();
  }

  /** Newest first. */
  list(): ConversationItem[] {
    return this.#options.db
      .select()
      .from(conversations)
      .orderBy(desc(conversations.updatedAt), desc(conversations.id))
      .all()
      .map(({ id, title, updatedAt }) => ({ id, title, updatedAt: updatedAt.getTime() }));
  }

  get(conversationId: number): Conversation {
    const { db } = this.#options;
    const { id, title, updatedAt, scope } = this.#require(conversationId);
    const rows = this.#messages(conversationId);
    const citations = loadCitations(
      db,
      rows.map((row) => row.id),
    );
    return {
      id,
      title,
      updatedAt: updatedAt.getTime(),
      scope: {
        folders: db
          .select({ id: folders.id, name: folders.name })
          .from(folders)
          .where(inArray(folders.id, scope.folderIds))
          .all(),
        documents: db
          .select({ id: documents.id, name: documents.name })
          .from(documents)
          .where(inArray(documents.id, scope.documentIds))
          .all(),
      },
      messages: rows.map((row) => this.#toMessage(row, citations.get(row.id) ?? [])),
    };
  }

  /** Stores the question and starts to answer it. */
  ask({ conversationId, text, scope }: NewQuestion): { conversationId: number } {
    const { db } = this.#options;
    if (conversationId !== undefined && this.#running.has(conversationId)) {
      throw new AppError('INVALID_REQUEST');
    }
    const id = db.transaction((tx) => {
      if (conversationId !== undefined) {
        this.#require(conversationId);
        tx.update(conversations).set({ scope }).where(eq(conversations.id, conversationId)).run();
      }
      const target =
        conversationId ??
        tx
          .insert(conversations)
          .values({ title: toTitle(text), scope })
          .returning({ id: conversations.id })
          .get().id;
      tx.insert(messages)
        .values({ conversationId: target, role: 'user', content: text, status: 'complete' })
        .run();
      return target;
    });
    this.#start(id);
    return { conversationId: id };
  }

  /** Replaces the last answer by a new one. */
  retry(conversationId: number): void {
    const last = this.#messages(conversationId).at(-1);
    if (last?.role !== 'assistant' || this.#running.has(conversationId)) {
      throw new AppError('INVALID_REQUEST');
    }
    this.#options.db.delete(messages).where(eq(messages.id, last.id)).run();
    this.#start(conversationId);
  }

  /** Keeps what was written so far. */
  async stop(conversationId: number): Promise<void> {
    const running = this.#running.get(conversationId);
    running?.controller.abort();
    await running?.finished;
  }

  rename(conversationId: number, title: string): void {
    this.#require(conversationId);
    const { db, onChanged } = this.#options;
    db.update(conversations).set({ title }).where(eq(conversations.id, conversationId)).run();
    onChanged();
  }

  async remove(conversationId: number): Promise<void> {
    await this.stop(conversationId);
    this.#options.db.delete(conversations).where(eq(conversations.id, conversationId)).run();
    this.#options.onChanged();
  }

  async removeAll(): Promise<void> {
    await Promise.all([...this.#running.keys()].map((id) => this.stop(id)));
    this.#options.db.delete(conversations).run();
    this.#options.onChanged();
  }

  #start(conversationId: number): void {
    const { db, onChanged } = this.#options;
    const { messageId } = db
      .insert(messages)
      .values({ conversationId, role: 'assistant', content: '', status: 'writing' })
      .returning({ messageId: messages.id })
      .get();
    db.update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId))
      .run();
    const running: Running = {
      messageId,
      controller: new AbortController(),
      step: 'understanding',
      answer: nothing,
      finished: Promise.resolve(),
    };
    this.#running.set(conversationId, running);
    running.finished = this.#answer(conversationId, running);
    onChanged();
  }

  async #answer(conversationId: number, running: Running): Promise<void> {
    const { db, answering, onProgress, onChanged, onUnexpectedError } = this.#options;
    const { messageId } = running;
    const report = () => {
      const [row] = db.select().from(messages).where(eq(messages.id, messageId)).all();
      if (row) onProgress(conversationId, this.#toMessage(row, []));
    };
    const finish = (
      status: MessageStatus,
      { text, cited }: CheckedAnswer,
      more: Partial<typeof messages.$inferInsert> = {},
    ) =>
      db.transaction((tx) => {
        tx.update(messages)
          .set({ content: text, status, ...more })
          .where(eq(messages.id, messageId))
          .run();
        saveCitations(tx, messageId, cited);
      });

    try {
      const { scope } = this.#require(conversationId);
      const result = await answering.ask(
        {
          ...toQuestion(this.#messages(conversationId)),
          documentIds: this.#documentsIn(scope),
        },
        {
          signal: running.controller.signal,
          onStep: (step) => {
            running.step = step;
            report();
          },
          onText: (answer) => {
            running.answer = answer;
            report();
          },
        },
      );
      const { status, meaning, coverage, kind, isCut, lacksTable, attachments } = result;
      finish(status === 'answered' ? 'complete' : 'insufficient', result, {
        notes: { meaning, coverage, isCut, isOverview: kind === 'overview', lacksTable },
        attachments: attachments.length > 0 ? attachments : null,
      });
    } catch (error) {
      if (isCancellation(error)) {
        finish('stopped', running.answer);
      } else {
        const isExpected = error instanceof AppError;
        if (!isExpected) onUnexpectedError(error);
        finish('failed', running.answer, { errorCode: isExpected ? error.code : 'INTERNAL' });
      }
    } finally {
      this.#running.delete(conversationId);
      onChanged();
    }
  }

  /** Undefined stands for all documents. */
  #documentsIn({ folderIds, documentIds }: ChatScope): number[] | undefined {
    if (folderIds.length === 0 && documentIds.length === 0) return undefined;
    const { library } = this.#options;
    const inFolders = folderIds.flatMap((folderId) => library.documentIds({ folderId }));
    return [...new Set([...inFolders, ...documentIds])];
  }

  #require(conversationId: number) {
    const row = this.#options.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .get();
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  #messages(conversationId: number) {
    return this.#options.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId)))
      .orderBy(asc(messages.id))
      .all();
  }

  #toMessage(row: typeof messages.$inferSelect, citations: Citation[]): ChatMessage {
    const { id, role, content, status, errorCode, notes, conversationId, attachments } = row;
    const running = this.#running.get(conversationId);
    const live = running?.messageId === id ? running : undefined;
    return {
      id,
      role,
      text: live ? live.answer.text : content,
      status,
      step: live ? live.step : null,
      error: errorCode ? describeError(errorCode) : null,
      notes,
      attachments: attachments ?? [],
      citations: live
        ? live.answer.cited.map((passage, index) => ({
            number: index + 1,
            documentId: passage.documentId,
            documentName: passage.documentName,
            folderPath: passage.folderPath,
            versionNumber: passage.versionNumber,
            location: passage.location,
            excerpt: passage.text,
            lowConfidence: false,
            isOutdated: false,
          }))
        : citations,
    };
  }
}

function toTitle(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > longestTitle ? `${line.slice(0, longestTitle - 1).trimEnd()}…` : line;
}

/** The last question, and the ones before it that have an answer. */
function toQuestion(rows: (typeof messages.$inferSelect)[]): { text: string; history: Exchange[] } {
  const history: Exchange[] = [];
  let question = '';
  for (const { role, content, status } of rows) {
    if (role === 'user') question = content;
    else if (status === 'complete') {
      const answer = content.replace(new RegExp(` ?${markPattern.source}`, 'g'), '');
      history.push({ question, answer });
    }
  }
  return { text: question, history };
}
