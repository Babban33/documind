import { expect, test } from 'vitest';
import { chunks, documents, documentVersions, segments } from '../../../src/core/db/schema';
import type { ExtractionPart } from '../../../src/shared/domain/extraction';
import { setUpLibrary } from './library-set-up';

/** A parser that gives one page for each paragraph of a file. */
async function setUp() {
  const { readFile } = await import('node:fs/promises');
  const extract = async (
    { path }: { path: string },
    { onEvent }: { onEvent: (part: ExtractionPart) => void },
  ) => {
    const pages = (await readFile(path, 'utf8')).split('\n\n');
    onEvent({
      progress: 1,
      segments: pages.map((text, index) => ({ text, location: { kind: 'page', page: index + 1 } })),
    });
    return { unitCount: pages.length, pagesToRecognise: [] };
  };
  const set = await setUpLibrary({
    chunks: true,
    parsers: {
      get: () =>
        Promise.resolve({
          call: (_method: string, input: never, options: never) => extract(input, options),
        } as never),
      stop: () => Promise.resolve(),
    },
  });
  const passages = () =>
    set.db
      .select()
      .from(chunks)
      .all()
      .map(({ text, location }) => [text, location.kind === 'page' && location.page]);
  return { ...set, passages };
}

test('stores the passages of a document with their places', async () => {
  const { db, add, write, passages, chunked } = await setUp();
  const long = 'A sentence that is repeated to fill the page. '.repeat(120);
  await add(await write('a.txt', `First page\n\n${long}\n\n \n\nLast page`));

  const rows = db.select().from(chunks).all();
  expect(rows.map(({ ordinal }) => ordinal)).toEqual(rows.map((_, index) => index));
  const pages = passages().map(([, page]) => page);
  expect([...new Set(pages)]).toEqual([1, 2, 4]);
  expect(pages.filter((page) => page === 2).length).toBeGreaterThan(1);

  const texts = new Map(
    db
      .select()
      .from(segments)
      .all()
      .map(({ id, text }) => [id, text]),
  );
  for (const { segmentId, start, end, text } of rows) {
    expect(texts.get(segmentId)?.slice(start, end)).toBe(text);
  }
  expect(chunked).toHaveBeenCalledExactlyOnceWith(1, 1);
  expect(db.select().from(documents).get()).toMatchObject({
    status: 'chunked',
    currentVersionId: 1,
  });
});

test('a new version replaces the passages, and unchanged text keeps its hash', async () => {
  const { db, add, write, passages } = await setUp();
  const path = await write('a.txt', 'One\n\nTwo');
  await add(path);
  const before = db.select().from(chunks).all();

  await write('a.txt', 'One\n\nTwo is different');
  await add(path);
  const after = db.select().from(chunks).all();
  expect(passages()).toEqual([
    ['One', 1],
    ['Two is different', 2],
  ]);
  expect(after[0]?.hash).toBe(before[0]?.hash);
  expect(after[1]?.hash).not.toBe(before[1]?.hash);
  expect(db.select().from(segments).all()).toHaveLength(4);
});

test('late work on an old version does not replace the new one', async () => {
  const { db, add, write, passages, chunking, settled } = await setUp();
  const path = await write('a.txt', 'Old');
  await add(path);
  await write('a.txt', 'New text');
  await add(path);
  const [old] = db.select().from(documentVersions).all();
  chunking.add(1, old?.id ?? 0, 'recognised');
  await settled();
  expect(passages()).toEqual([['New text', 1]]);
});
