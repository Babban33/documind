import { expect, test, vi } from 'vitest';
import { dataRows, dataTables, documents, segments } from '../../../src/core/db/schema';
import type { ParserService } from '../../../src/node-shared/services';
import type { ExtractionPart, ExtractionResult } from '../../../src/shared/domain/extraction';
import { AppError } from '../../../src/shared/errors';
import { setUpLibrary } from './library-set-up';

type Extract = (
  input: ParserService['extract']['input'],
  options: { signal: AbortSignal; onEvent: (part: ExtractionPart) => void },
) => Promise<ExtractionResult>;

const result: ExtractionResult = { unitCount: 2, pagesToRecognise: [2] };
const page = (number: number, text: string) => ({
  text,
  location: { kind: 'page' as const, page: number },
});

async function setUp(extract: Extract) {
  const stop = vi.fn(() => Promise.resolve());
  const library = await setUpLibrary({
    parsers: {
      get: () =>
        Promise.resolve({
          call: (_method: string, input: never, options: never) => extract(input, options),
        } as never),
      stop,
    },
    silenceLimitMs: 100,
    cancelLimitMs: 20,
  });
  return { ...library, stop };
}

test('stores segments, tables and rows in order', async () => {
  const {
    db,
    write,
    add,
    documents: list,
    extracted,
  } = await setUp((_input, { onEvent }) => {
    onEvent({ progress: 0.5, segments: [page(1, 'one'), page(2, 'two!')] });
    const location = { kind: 'cells' as const, sheet: 'S', range: 'A1:B3' };
    onEvent({
      progress: 0.8,
      table: { name: 'S', location, columns: [{ name: 'a', type: 'number' }], confirmed: true },
      rows: [{ sourceRow: 2, cells: [1] }],
    });
    onEvent({ progress: 1, rows: [{ sourceRow: 3, cells: [null] }] });
    return Promise.resolve(result);
  });
  await add(await write('a.pdf', '%PDF-'));
  expect(list()).toMatchObject([{ status: 'extracted' }]);
  expect(db.select().from(segments).all()).toMatchObject([
    { ordinal: 0, text: 'one' },
    { ordinal: 1, text: 'two!' },
  ]);
  expect(db.select().from(dataTables).all()).toMatchObject([{ name: 'S', rowCount: 2 }]);
  expect(db.select().from(dataRows).all()).toMatchObject([
    { position: 0, sourceRow: 2, cells: [1] },
    { position: 1, sourceRow: 3, cells: [null] },
  ]);
  expect(extracted).toHaveBeenCalledWith(1, 1, result);
});

test('an attempt after a crash starts from the beginning', async () => {
  let attempts = 0;
  const {
    db,
    write,
    add,
    documents: list,
  } = await setUp((_input, { onEvent }) => {
    onEvent({ progress: 0.5, segments: [page(1, 'one')] });
    return ++attempts < 2 ? Promise.reject(new AppError('UNAVAILABLE')) : Promise.resolve(result);
  });
  await add(await write('a.pdf', '%PDF-'));
  expect(attempts).toBe(2);
  expect(db.select().from(segments).all()).toHaveLength(1);
  expect(list()).toMatchObject([{ status: 'extracted' }]);
});

test('a file that always crashes its parser is reported as damaged', async () => {
  const {
    write,
    add,
    documents: list,
  } = await setUp(() => Promise.reject(new AppError('UNAVAILABLE')));
  await add(await write('a.pdf', '%PDF-'));
  expect(list()).toMatchObject([{ status: 'failed', error: { code: 'FILE_DAMAGED' } }]);
});

test('stops a parser that no longer reacts, and continues with other files', async () => {
  const {
    write,
    add,
    documents: list,
    stop,
  } = await setUp(({ type }) =>
    type === 'pdf'
      ? new Promise((_resolve, reject) => {
          stop.mockImplementation(() => {
            reject(new AppError('UNAVAILABLE'));
            return Promise.resolve();
          });
        })
      : Promise.resolve({ unitCount: null, pagesToRecognise: [] }),
  );
  await add(await write('stuck.pdf', '%PDF-'), await write('fine.txt', 'text'));
  expect(stop).toHaveBeenCalledTimes(1);
  expect(list()).toMatchObject([
    { name: 'fine.txt', status: 'extracted' },
    { name: 'stuck.pdf', status: 'failed', error: { code: 'TIMED_OUT' } },
  ]);
});

test('removing a document stops its parser', async () => {
  const started = Promise.withResolvers<void>();
  const { db, write, importer, queue, library, stop } = await setUp(() => {
    started.resolve();
    return new Promise((_resolve, reject) => {
      stop.mockImplementation(() => {
        reject(new AppError('UNAVAILABLE'));
        return Promise.resolve();
      });
    });
  });
  await importer.importPaths([await write('a.pdf', '%PDF-')]);
  await started.promise;
  void queue.cancel({ documentIds: [1] });
  library.remove([1]);
  await vi.waitFor(() => expect(stop).toHaveBeenCalled());
  expect(db.select().from(documents).all()).toEqual([]);
});
