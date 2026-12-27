import { eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { documents, documentVersions, segments } from '../../../src/core/db/schema';
import type { RecognitionOptions } from '../../../src/core/library/recognition';
import type { RpcPeer } from '../../../src/node-shared/rpc';
import type { ParserService } from '../../../src/node-shared/services';
import { AppError } from '../../../src/shared/errors';
import { setUpLibrary } from './library-set-up';

type Read = (page: number) => Promise<ParserService['recognise']['output']>;

/** A document of three pages. The second one has digital text. */
async function setUp(read: Read, pageLimitMs?: number) {
  let end: (reason: Error) => void = () => undefined;
  const stop = vi.fn(() => {
    end(new AppError('UNAVAILABLE'));
    return Promise.resolve();
  });
  const call = vi.fn((_method: string, { page }: { page: number; known: string[] }) => {
    const { promise, resolve, reject } =
      Promise.withResolvers<ParserService['recognise']['output']>();
    end = reject;
    read(page).then(resolve, reject);
    return promise;
  });
  const reader: RecognitionOptions['reader'] = {
    get: () => Promise.resolve({ call } as unknown as RpcPeer<ParserService>),
    stop,
  };
  const set = await setUpLibrary({ reader, ...(pageLimitMs ? { pageLimitMs } : {}) });
  await set.importer.importPaths([await set.write('scan.pdf', '%PDF-1.7')]);
  await vi.waitFor(() => expect(set.documents()[0]?.status).toBe('imported'));
  const [version] = set.db.select().from(documentVersions).all();
  const versionId = version?.id ?? 0;
  for (const [ordinal, text] of ['', 'Digital', ''].entries()) {
    const location = { kind: 'page' as const, page: ordinal + 1 };
    set.db.insert(segments).values({ versionId, ordinal, text, location }).run();
  }
  const start = () =>
    set.queue.add({
      kind: 'recognise',
      key: 'recognise',
      documentId: set.documents()[0]?.id ?? 0,
      payload: { versionId, pages: [1, 3] },
    });
  const texts = () =>
    set.db
      .select()
      .from(segments)
      .all()
      .map(({ text }) => text);
  const status = () => set.documents()[0]?.status;
  return { ...set, call, stop, start, texts, status, versionId };
}

const answer = (text: string, confidence: number) =>
  Promise.resolve({
    pictureHash: text,
    result: {
      text,
      boxes: [{ start: 0, end: text.length, x: 0, y: 0, width: 1, height: 1, confidence }],
    },
  });

test('fills in the pages that need it, and averages the confidence', async () => {
  const { db, start, texts, status, call, recognised, versionId } = await setUp((page) =>
    page === 1 ? answer('One', 90) : answer('Third page', 60),
  );
  start();
  await vi.waitFor(() => expect(status()).toBe('extracted'));
  expect(texts()).toEqual(['One', 'Digital', 'Third page']);
  expect(call.mock.calls.map(([, { page }]) => page)).toEqual([1, 3]);
  expect(recognised).toHaveBeenCalledExactlyOnceWith(1, versionId);
  const [version] = db.select().from(documentVersions).all();
  expect(version?.characterCount).toBe(20);
  expect(version?.ocrConfidence).toBeCloseTo((90 * 3 + 60 * 10) / 13);
});

test('continues after an interruption without reading a page twice', async () => {
  const { db, start, status, call } = await setUp(() => answer('New', 90));
  const boxes = [{ start: 0, end: 5, x: 0, y: 0, width: 1, height: 1, confidence: 80 }];
  db.update(segments).set({ text: 'Known', boxes }).where(eq(segments.ordinal, 0)).run();
  start();
  await vi.waitFor(() => expect(status()).toBe('extracted'));
  expect(call.mock.calls.map(([, { page }]) => page)).toEqual([3]);
});

test('one bad page does not stop the others', async () => {
  const { start, texts, status, call } = await setUp((page) =>
    page === 1 ? Promise.reject(new AppError('UNAVAILABLE')) : answer('Third', 90),
  );
  start();
  await vi.waitFor(() => expect(status()).toBe('extracted'));
  expect(texts()).toEqual(['', 'Digital', 'Third']);
  // A crash can be a coincidence, so the page gets a second chance.
  expect(call.mock.calls.map(([, { page }]) => page)).toEqual([1, 1, 3]);
});

test('reports a document of which no page can be read', async () => {
  const {
    start,
    status,
    documents: list,
  } = await setUp(() => Promise.reject(new AppError('FILE_DAMAGED')));
  start();
  await vi.waitFor(() => expect(status()).toBe('failed'));
  expect(list()[0]?.error?.code).toBe('FILE_DAMAGED');
});

test('stops the process when it is cancelled or takes too long', async () => {
  const never: Read = () => new Promise(() => undefined);
  const first = await setUp(never);
  first.start();
  await vi.waitFor(() => expect(first.call).toHaveBeenCalled());
  await first.queue.cancel();
  expect(first.stop).toHaveBeenCalled();
  expect(first.status()).toBe('cancelled');

  const second = await setUp(never, 10);
  second.start();
  await vi.waitFor(() => expect(second.status()).toBe('failed'));
  expect(second.documents()[0]?.error?.code).toBe('TIMED_OUT');
});

test('a cancelled document keeps its digital text', async () => {
  const { db, start, call, queue, status } = await setUp(() => new Promise(() => undefined));
  db.update(documents).set({ status: 'extracted' }).run();
  start();
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  await queue.cancel();
  expect(status()).toBe('extracted');
});

test('reads only the changed pages of a new version', async () => {
  const {
    db,
    call,
    start,
    status,
    texts,
    versionId,
    queue,
    documents: list,
  } = await setUp((page) => (page === 1 ? answer('One', 90) : answer('Three', 80)));
  start();
  await vi.waitFor(() => expect(status()).toBe('extracted'));

  // In the new version, only the picture of the third page is different.
  const next = db
    .insert(documentVersions)
    .values({
      ...db.select().from(documentVersions).all()[0],
      id: versionId + 1,
      number: 2,
    } as never)
    .returning()
    .get();
  for (const page of [1, 3]) {
    const location = { kind: 'page' as const, page };
    db.insert(segments).values({ versionId: next.id, ordinal: page, text: '', location }).run();
  }
  call.mockImplementation((_method, { page, known }) => {
    expect(known).toEqual(['One', 'Three']);
    return page === 1 ? Promise.resolve({ pictureHash: 'One' }) : answer('Changed', 70);
  });
  const documentId = list()[0]?.id ?? 0;
  const payload = { versionId: next.id, pages: [1, 3] };
  queue.add({ kind: 'recognise', key: 'next', documentId, payload });
  await vi.waitFor(() => expect(texts()).toEqual(['One', 'Digital', 'Three', 'One', 'Changed']));
  const [first, , , copied] = db.select().from(segments).all();
  expect(copied?.boxes).toEqual(first?.boxes);
});
