import { expect, test, vi } from 'vitest';
import type { Answer, AskOptions, Question } from '../../../src/core/answering/answering';
import { Conversations } from '../../../src/core/answering/conversations';
import type { Evidence } from '../../../src/core/answering/evidence';
import { folders, messages } from '../../../src/core/db/schema';
import { CancelledError } from '../../../src/node-shared/rpc';
import { type ChatMessage, wholeLibrary } from '../../../src/shared/domain/chat';
import { AppError } from '../../../src/shared/errors';
import { setUpSearch } from './search-set-up';

function setUp() {
  const set = setUpSearch();
  const passage = {
    chunkId: 1,
    documentId: 1,
    documentName: 'a.pdf',
    folderPath: '',
    versionNumber: 1,
    location: { kind: 'page', page: 1 },
    text: 'The budget is 5',
    tag: 1,
  } as Evidence;
  const answer: Answer = {
    status: 'answered',
    text: 'It is 5 [[1]].',
    cited: [passage],
    evidence: [passage],
    isCut: false,
    kind: 'lookup',
    meaning: 'used',
    coverage: { used: 1, total: 1 },
    lacksTable: null,
    attachments: [],
  };
  const ask = vi.fn<(question: Question, options?: AskOptions) => Promise<Answer>>(() =>
    Promise.resolve(answer),
  );
  const progress: ChatMessage[] = [];
  const onChanged = vi.fn();
  const onUnexpectedError = vi.fn();
  const create = () =>
    new Conversations({
      ...set,
      answering: { ask },
      onProgress: (_id, message) => progress.push(message),
      onChanged,
      onUnexpectedError,
    });
  const chat = create();
  const settled = (id: number) =>
    vi.waitFor(() => expect(chat.get(id).messages.at(-1)?.status).not.toBe('writing'));
  /** Asks a question and waits for the answer. */
  const say = async (text: string, conversationId?: number) => {
    const started = chat.ask({ conversationId, text, scope: wholeLibrary });
    await settled(started.conversationId);
    return started.conversationId;
  };
  return {
    ...set,
    ask,
    answer,
    passage,
    chat,
    create,
    say,
    settled,
    progress,
    onChanged,
    onUnexpectedError,
  };
}

test('stores questions, answers and citations', async () => {
  const { add, chat, create, say } = setUp();
  add({ name: 'a.pdf', pages: ['The budget is 5'] });
  const id = await say('What is\nthe budget?');
  const expected = {
    id,
    title: 'What is the budget?',
    scope: { folders: [], documents: [] },
    messages: [
      { role: 'user', text: 'What is\nthe budget?', status: 'complete', citations: [] },
      {
        role: 'assistant',
        text: 'It is 5 [[1]].',
        status: 'complete',
        step: null,
        error: null,
        notes: { meaning: 'used', isCut: false, isOverview: false },
        citations: [
          { number: 1, documentId: 1, documentName: 'a.pdf', excerpt: 'The budget is 5' },
        ],
      },
    ],
  };
  expect(chat.get(id)).toMatchObject(expected);
  // The same after a restart.
  expect(create().get(id)).toMatchObject(expected);
  expect(chat.list()).toMatchObject([{ id, title: 'What is the budget?' }]);
});

test('gives earlier answers to the next question, without marks', async () => {
  const { ask, answer, say } = setUp();
  const id = await say('What is the budget?');
  ask.mockResolvedValueOnce({ ...answer, status: 'insufficient', text: '', cited: [] });
  await say('And the colour?', id);
  await say('And last year?', id);
  expect(ask.mock.lastCall?.[0]).toMatchObject({
    text: 'And last year?',
    history: [{ question: 'What is the budget?', answer: 'It is 5.' }],
  });
});

test('shows the text while it is written, and keeps it when stopped', async () => {
  const { ask, add, passage, chat, progress } = setUp();
  add({ pages: ['The budget is 5'] });
  ask.mockImplementationOnce((_question, options) => {
    options?.onStep?.('searching');
    options?.onText?.({ text: 'It is [[1]]', cited: [passage] });
    return new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new CancelledError()));
    });
  });
  const { conversationId } = chat.ask({ text: 'budget', scope: wholeLibrary });
  const live = { status: 'writing', step: 'searching', text: 'It is [[1]]' };
  expect(chat.get(conversationId).messages[1]).toMatchObject(live);
  expect(progress).toHaveLength(2);
  expect(progress[1]).toMatchObject({ ...live, citations: [{ number: 1 }] });
  // Only one answer at a time.
  expect(() => chat.ask({ conversationId, text: 'more', scope: wholeLibrary })).toThrow();
  expect(() => chat.retry(conversationId)).toThrow();

  await chat.stop(conversationId);
  expect(chat.get(conversationId).messages[1]).toMatchObject({
    status: 'stopped',
    text: 'It is [[1]]',
    citations: [{ number: 1 }],
  });
  chat.retry(conversationId);
  await vi.waitFor(() =>
    expect(chat.get(conversationId).messages.at(-1)).toMatchObject({ status: 'complete' }),
  );
  expect(chat.get(conversationId).messages).toHaveLength(2);
});

test('explains failures, and reports only the unexpected ones', async () => {
  const { ask, chat, say, onUnexpectedError } = setUp();
  ask.mockRejectedValueOnce(new AppError('MODEL_NONE'));
  const id = await say('one');
  expect(chat.get(id).messages[1]).toMatchObject({
    status: 'failed',
    error: { code: 'MODEL_NONE' },
  });
  expect(onUnexpectedError).not.toHaveBeenCalled();
  ask.mockRejectedValueOnce(new Error('private text'));
  await say('two', id);
  expect(chat.get(id).messages[3]).toMatchObject({ status: 'failed', error: { code: 'INTERNAL' } });
  expect(onUnexpectedError).toHaveBeenCalledOnce();
});

test('limits the answer to the chosen folders and documents', async () => {
  const { db, library, add, ask, chat, settled } = setUp();
  const folder = db
    .insert(folders)
    .values({ name: 'Finance', sourcePath: '/f' })
    .returning({ id: folders.id })
    .get().id;
  const inside = add({ name: 'in.pdf', pages: ['a'], folderId: folder });
  const other = add({ name: 'other.pdf', pages: ['b'] });
  add({ name: 'unused.pdf', pages: ['c'] });
  const scope = { folderIds: [folder], documentIds: [other, inside] };
  const { conversationId } = chat.ask({ text: 'question', scope });
  await settled(conversationId);
  expect(ask.mock.lastCall?.[0].documentIds).toEqual([inside, other]);
  expect(chat.get(conversationId).scope).toEqual({
    folders: [{ id: folder, name: 'Finance' }],
    documents: [
      { id: inside, name: 'in.pdf' },
      { id: other, name: 'other.pdf' },
    ],
  });

  // A scope whose documents are all gone must not silently become the whole library.
  library.remove([other, inside]);
  chat.ask({ conversationId, text: 'again', scope: { folderIds: [], documentIds: [other] } });
  await settled(conversationId);
  expect(ask.mock.lastCall?.[0].documentIds).toEqual([other]);
  expect(chat.get(conversationId).scope.documents).toEqual([]);
});

test('an answer that was interrupted by the end of the application counts as stopped', () => {
  const { db, chat, create, ask } = setUp();
  ask.mockReturnValueOnce(new Promise(() => undefined));
  const { conversationId } = chat.ask({ text: 'question', scope: wholeLibrary });
  expect(db.select().from(messages).all().at(-1)?.status).toBe('writing');
  expect(create().get(conversationId).messages[1]).toMatchObject({ status: 'stopped', text: '' });
});

test('renames and removes conversations', async () => {
  const { db, chat, say } = setUp();
  const id = await say('x'.repeat(200));
  expect(chat.list()[0]?.title).toHaveLength(80);
  chat.rename(id, 'Budget');
  expect(chat.list()[0]?.title).toBe('Budget');
  await chat.remove(id);
  expect(chat.list()).toEqual([]);
  expect(db.select().from(messages).all()).toEqual([]);
  expect(() => chat.get(id)).toThrow();
});

test('removes all conversations, even while an answer is written', async () => {
  const { db, chat, say, ask } = setUp();
  await say('First');
  ask.mockImplementation(
    (_question, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new CancelledError()));
      }),
  );
  chat.ask({ text: 'Second', scope: wholeLibrary });
  await chat.removeAll();
  expect(chat.list()).toEqual([]);
  expect(db.select().from(messages).all()).toEqual([]);
});

test('keeps the charts of an answer', async () => {
  const { ask, answer, say, create } = setUp();
  const attachments = [{ version: '1.0' }];
  ask.mockResolvedValueOnce({ ...answer, attachments });
  const id = await say('Draw it');
  expect(
    create()
      .get(id)
      .messages.map((message) => message.attachments),
  ).toEqual([[], attachments]);
});
