import { expect, onTestFinished, test, vi } from 'vitest';
import { documents, folders, jobs, segments, summaryNotes } from '../../../src/core/db/schema';
import { JobQueue } from '../../../src/core/jobs/queue';
import type { Model } from '../../../src/core/models/models';
import { findChanges } from '../../../src/core/summaries/changes';
import { Summaries, type Target } from '../../../src/core/summaries/summaries';
import type { GenerateRequest } from '../../../src/node-shared/inference';
import { AppError } from '../../../src/shared/errors';
import { addSearch, setUpSearch } from './search-set-up';

/** Cites the first sentence of every source, or repeats the notes. */
function answer({ messages }: GenerateRequest): string {
  const prompt = messages.at(-1)?.content ?? '';
  const notes = /<notes>\n([^]*)\n<\/notes>/.exec(prompt)?.[1];
  if (notes) return notes;
  return [...prompt.matchAll(/<source tag="(S\d+)"[^>]*>\n> ([^.]*\.)/g)]
    .map(([, tag, text]) => `- ${text} [${tag}]`)
    .join('\n');
}

function setUp() {
  const set = setUpSearch();
  const { search } = addSearch(set);
  const generate = vi.fn((request: GenerateRequest) =>
    Promise.resolve({ text: answer(request), stopReason: 'end' as const, outputTokens: 1 }),
  );
  const state = { model: { hash: 'm1', name: 'Small model' } as Model | undefined };
  const summaries = new Summaries({
    db: set.db,
    queue: () => queue,
    search,
    runtime: {
      generate: (request, { signal }) => {
        signal?.throwIfAborted();
        return generate(request);
      },
      countTokens: () => Promise.resolve({ counts: [], contextSize: 8192 }),
    },
    chosenModel: () => state.model,
    temperature: () => 0,
  });
  const queue: JobQueue = new JobQueue({
    db: set.db,
    handlers: { summarise: summaries.job },
    laneLimit: () => 1,
    onChange: () => undefined,
    onUnexpectedError: (_job, error) => {
      throw error;
    },
    retryDelayMs: 1,
  });
  queue.start();
  onTestFinished(() => queue.stop());
  const settled = (target: Target) =>
    vi.waitFor(() => {
      expect(summaries.get(target).progress).toBeNull();
      return summaries.get(target);
    });
  const write = (target: Target) => {
    summaries.write(target);
    return settled(target);
  };
  const tasks = () => generate.mock.calls.map(([{ messages }]) => messages.at(-1)?.content ?? '');
  return { ...set, summaries, generate, state, queue, settled, write, tasks };
}

/** Each page is a passage of about 300 tokens that starts with a sentence of its own. */
const longPages = (count: number, more = '') =>
  Array.from(
    { length: count },
    (_, index) =>
      `Page number ${index} is about birds${more}. ${'Some more words follow here. '.repeat(45)}`,
  );

test('summarises a short document in one step and cites its passages', async () => {
  const { add, write, tasks } = setUp();
  const targetId = add({
    name: 'rent.pdf',
    pages: ['The rent is 900 euros.', 'It is due monthly.'],
  });
  const state = await write({ scope: 'document', targetId });
  expect(tasks()).toHaveLength(1);
  expect(state).toMatchObject({
    name: 'rent.pdf',
    error: null,
    canContinue: false,
    hasChanges: false,
  });
  expect(state.summary).toMatchObject({
    text: '- The rent is 900 euros. [[1]]\n- It is due monthly. [[2]]',
    modelName: 'Small model',
    versionNumber: 1,
    documentCount: 1,
    isSampled: false,
    outdated: null,
  });
  expect(state.summary?.citations).toMatchObject([
    { number: 1, documentId: targetId, location: { kind: 'page', page: 1 }, isOutdated: false },
    { number: 2, documentId: targetId, location: { kind: 'page', page: 2 } },
  ]);
});

test('citations survive every step of a long summary', async () => {
  const { add, write, tasks, db } = setUp();
  const more = ' and many other animals that live near the river'.repeat(5);
  const targetId = add({ pages: longPages(60, more) });
  const { summary } = await write({ scope: 'document', targetId });
  expect(tasks().length).toBeGreaterThan(8);
  expect(tasks().some((task) => task.includes('Shorten them'))).toBe(true);
  expect(summary?.citations).toHaveLength(60);
  for (const { number, location, excerpt } of summary?.citations ?? []) {
    const page = location.kind === 'page' ? location.page - 1 : -1;
    expect(summary?.text).toContain(`Page number ${page} is about birds${more}. [[${number}]]`);
    expect(excerpt).toContain(`Page number ${page} `);
  }
  expect(db.select().from(summaryNotes).all().length).toBe(tasks().length - 1);
});

test('continues a stopped summary without repeating finished steps', async () => {
  const { add, summaries, generate, settled, tasks, write } = setUp();
  const target: Target = { scope: 'document', targetId: add({ pages: longPages(40) }) };
  const { promise, resolve } = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  const quick = generate.getMockImplementation();
  generate.mockImplementation(async (request) => {
    if (generate.mock.calls.length === 4) {
      reached.resolve();
      await promise;
    }
    return { text: answer(request), stopReason: 'end', outputTokens: 1 };
  });
  summaries.write(target);
  await reached.promise;
  expect(summaries.get(target).progress).not.toBeNull();
  const stopped = summaries.stop(target);
  resolve();
  await stopped;
  expect(await settled(target)).toMatchObject({ summary: null, canContinue: true, error: null });

  const before = tasks();
  generate.mockClear();
  if (quick) generate.mockImplementation(quick);
  const { summary, canContinue } = await write(target);
  expect(canContinue).toBe(false);
  expect(summary?.citations).toHaveLength(40);
  // The fourth step was stopped, so only the first three are known.
  for (const known of before.slice(0, 3)) expect(tasks()).not.toContain(known);
  expect(tasks()).toContain(before[3]);
});

test('says when a summary is outdated, and reads only the changed part again', async () => {
  const { add, setPages, write, summaries, generate } = setUp();
  const pages = longPages(40);
  const target: Target = { scope: 'document', targetId: add({ pages }) };
  await write(target);
  const steps = generate.mock.calls.length;
  generate.mockClear();

  setPages(target.targetId, pages.with(39, 'The last page is short now.'));
  const { summary } = summaries.get(target);
  expect(summary).toMatchObject({
    versionNumber: 1,
    outdated: { added: 0, changed: 1, removed: 0 },
  });
  expect(summary?.citations.every(({ isOutdated }) => isOutdated)).toBe(true);

  const again = await write(target);
  expect(again.summary).toMatchObject({ versionNumber: 2, outdated: null });
  expect(again.summary?.text).toContain('The last page is short now.');
  expect(generate.mock.calls.length).toBeLessThan(steps / 2);
});

test('summarises folders and the whole library, and notices other documents', async () => {
  const { db, library, add, write, summaries } = setUp();
  const { folderId } = db
    .insert(folders)
    .values({ name: 'Offers', sourcePath: '/offers' })
    .returning({ folderId: folders.id })
    .get();
  const first = add({ name: 'a.pdf', folderId, pages: ['The first offer is 10 euros.'] });
  add({ name: 'b.pdf', folderId, pages: ['The second offer is 20 euros.'] });
  add({ name: 'c.pdf', pages: ['Nothing about offers.'] });

  const folder: Target = { scope: 'folder', targetId: folderId };
  const whole: Target = { scope: 'collection', targetId: 0 };
  expect((await write(folder)).summary).toMatchObject({ documentCount: 2, readCount: 2 });
  expect((await write(whole)).summary).toMatchObject({ documentCount: 3 });
  expect(summaries.get(folder).name).toBe('Offers');

  library.remove([first]);
  add({ name: 'd.pdf', folderId, pages: ['The third offer.'] });
  const { summary } = summaries.get(folder);
  expect(summary?.outdated).toEqual({ added: 1, changed: 0, removed: 1 });
  // The text of a removed document stays readable.
  expect(summary?.citations[0]).toMatchObject({
    documentId: null,
    excerpt: 'The first offer is 10 euros.',
  });

  library.removeFolder(folderId);
  summaries.removeUnused();
  expect(() => summaries.get(folder)).toThrow(AppError);
  expect(summaries.get(whole).summary?.outdated).toMatchObject({ removed: 2 });
});

test('reads parts of the documents if a folder is large, and says so', async () => {
  const { db, add, write, tasks } = setUp();
  for (let index = 0; index < 30; index += 1) add({ pages: longPages(8) });
  db.$client.exec('UPDATE document_versions SET character_count = 10000');
  const { summary } = await write({ scope: 'collection', targetId: 0 });
  expect(summary).toMatchObject({ documentCount: 30, readCount: 30, isSampled: true });
  const read = new Set(tasks().flatMap((task) => task.match(/document-\d+\.pdf/g) ?? []));
  expect(read.size).toBe(30);
});

test('summarises what changed between two versions', async () => {
  const { add, setPages, write, tasks, generate } = setUp();
  const targetId = add({ name: 'rent.pdf', pages: ['Rent agreement.\nThe rent is 900 euros.'] });
  setPages(targetId, ['Rent agreement.\nThe rent is 950 euros.']);
  const target: Target = { scope: 'change', targetId };
  const { summary, hasChanges } = await write(target);
  expect(hasChanges).toBe(true);
  expect(tasks()[0]).toContain('old text">\n> The rent is 900 euros.');
  expect(tasks()[0]).toContain('new text">\n> The rent is 950 euros.');
  expect(tasks()[0]).not.toContain('Rent agreement');
  expect(summary).toMatchObject({ fromVersion: 1, versionNumber: 2, outdated: null });
  // Text that is only repeated says which version it is from.
  expect(summary?.text).toBe(
    '- **Before:** The rent is 900 euros. [[1]]\n- **Now:** The rent is 950 euros. [[2]]',
  );
  expect(summary?.citations).toMatchObject([
    { documentId: targetId, versionNumber: 1, isOutdated: true },
    { documentId: targetId, versionNumber: 2, isOutdated: false },
  ]);

  generate.mockClear();
  setPages(targetId, ['The rent is  950 euros.\n\nRent agreement.']);
  const same = await write(target);
  expect(same.summary?.text).toBe('The text of both versions is the same.');
  expect(generate).not.toHaveBeenCalled();
});

test('leaves out notes that the text does not support', async () => {
  const { add, write, generate, tasks } = setUp();
  generate.mockImplementationOnce(() =>
    Promise.resolve({
      text: '- Page number 0 is about birds. [S1]\n- There are 98765 birds. [S1]\n- Cut off in the mid',
      stopReason: 'length' as never,
      outputTokens: 1,
    }),
  );
  await write({ scope: 'document', targetId: add({ pages: longPages(20) }) });
  const final = tasks().at(-1);
  expect(final).toContain('Page number 0 is about birds. [S1]');
  expect(final).not.toContain('98765');
  expect(final).not.toContain('Cut off');
});

test('explains failures', async () => {
  const { db, add, write, summaries, state } = setUp();
  const targetId = add({ pages: [' '] });
  expect((await write({ scope: 'document', targetId })).error?.code).toBe('NO_TEXT');
  state.model = undefined;
  expect(() => summaries.write({ scope: 'document', targetId })).toThrow(AppError);
  expect(() => summaries.get({ scope: 'folder', targetId: 5 })).toThrow(AppError);
  expect(db.select().from(jobs).all()).toHaveLength(1);
  expect(db.select().from(documents).all()).toHaveLength(1);
  expect(db.select().from(segments).all()).toHaveLength(1);
});

test('names the changes that the model does not mention', async () => {
  const { add, setPages, write, generate } = setUp();
  const targetId = add({ pages: ['The rent is 900 euros.', 'It ends in May.'] });
  setPages(targetId, ['The rent is 950 euros.', 'It ends in June.']);
  generate.mockResolvedValueOnce({
    text: 'Place 1:\nThe rent rose from 900 [S1] to 950 euros [S2].',
    stopReason: 'end',
    outputTokens: 1,
  });
  const { summary } = await write({ scope: 'change', targetId });
  expect(summary?.text).toMatch(
    /\n\nChanged text that is not mentioned above: \[\[3\]\] \[\[4\]\]$/,
  );
  expect(summary?.text).toMatch(/^The rent rose/);
  expect(summary?.citations.map(({ excerpt }) => excerpt).slice(2)).toEqual([
    'It ends in May.',
    'It ends in June.',
  ]);
});

test('finds changed lines with their places', () => {
  const lines = (text: string) => ({
    text,
    location: {
      kind: 'lines' as const,
      start: 11,
      end: 10 + text.split('\n').length,
      headings: [],
    },
  });
  const at = (start: number, end: number) => ({ kind: 'lines', start, end, headings: [] });
  expect(
    findChanges([lines('a\nb\nc\nd'), lines('e')], [lines('a\nX\nY\nd\nc'), lines('e\nZ')]),
  ).toEqual([
    { kind: 'removed', text: 'b', location: at(12, 12), place: 1 },
    { kind: 'added', text: 'X\nY', location: at(12, 13), place: 1 },
    { kind: 'added', text: 'Z', location: at(12, 12), place: 2 },
  ]);
  const cells = (text: string) => ({
    text,
    location: { kind: 'cells' as const, sheet: null, range: 'A1:B3' },
  });
  const before = cells('Month | Sales\nJan | 1\nFeb | 2');
  expect(findChanges([before], [cells('Month | Sales\nJan | 1\nFeb | 3')])).toMatchObject([
    { kind: 'removed', text: 'Month | Sales\nFeb | 2' },
    { kind: 'added', text: 'Month | Sales\nFeb | 3' },
  ]);
});
