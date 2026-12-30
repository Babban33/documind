import { resolve } from 'node:path';
import { asc } from 'drizzle-orm';
import { expect, onTestFinished, test, vi } from 'vitest';
import { openDatabase } from '../../../src/core/db/database';
import { jobs } from '../../../src/core/db/schema';
import { type JobHandler, JobQueue } from '../../../src/core/jobs/queue';
import { AppError } from '../../../src/shared/errors';

function setUp(run: JobHandler['run'], limit = 1) {
  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());
  const onEnd = vi.fn();
  const create = () =>
    new JobQueue({
      db,
      handlers: { work: { lane: 'work', run, onEnd } },
      laneLimit: () => limit,
      onChange: () => undefined,
      onUnexpectedError: () => undefined,
      retryDelayMs: 1,
    });
  const all = () => db.select().from(jobs).orderBy(asc(jobs.id)).all();
  const settled = () =>
    vi.waitFor(() => {
      const active = all().filter(({ status }) => status === 'queued' || status === 'running');
      expect(active).toEqual([]);
    });
  return { db, create, all, settled, onEnd };
}

/** A job that finishes when the test says so, or when it is cancelled. */
function controllable() {
  const started: string[] = [];
  const finish = new Map<string, () => void>();
  const run: JobHandler['run'] = (job, { signal }) =>
    new Promise((resolvePromise, reject) => {
      started.push(job.key);
      finish.set(job.key, resolvePromise);
      signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    });
  return { run, started, finish: (key: string) => finish.get(key)?.() };
}

test('runs jobs by priority, then in the order they were added', async () => {
  const order: string[] = [];
  const { create, settled } = setUp((job) => {
    order.push(job.key);
    return Promise.resolve();
  });
  const queue = create();
  queue.add({ kind: 'work', key: 'a' });
  queue.add({ kind: 'work', key: 'b' });
  queue.add({ kind: 'work', key: 'urgent', priority: 5 });
  queue.start();
  await settled();
  expect(order).toEqual(['urgent', 'a', 'b']);
});

test('respects the limit and does not add the same work twice', async () => {
  const { run, started, finish } = controllable();
  const { create, all, settled } = setUp(run, 2);
  const queue = create();
  queue.start();
  for (const key of ['a', 'b', 'c', 'a']) queue.add({ kind: 'work', key });
  expect(all()).toHaveLength(3);
  expect(started).toEqual(['a', 'b']);

  finish('a');
  await vi.waitFor(() => expect(started).toEqual(['a', 'b', 'c']));
  finish('b');
  finish('c');
  await settled();
});

test('retries temporary failures and then gives up', async () => {
  const run = vi.fn(() => Promise.reject(new AppError('UNAVAILABLE')));
  const { create, all, settled, onEnd } = setUp(run);
  const queue = create();
  queue.start();
  queue.add({ kind: 'work', key: 'a' });
  await settled();
  expect(run).toHaveBeenCalledTimes(3);
  expect(all()).toMatchObject([{ status: 'failed', attempts: 3, errorCode: 'UNAVAILABLE' }]);
  expect(onEnd).toHaveBeenCalledOnce();
});

test('does not retry permanent failures', async () => {
  const run = vi.fn(() => Promise.reject(new AppError('NOT_FOUND')));
  const { create, all, settled } = setUp(run);
  const queue = create();
  queue.start();
  queue.add({ kind: 'work', key: 'a' });
  await settled();
  expect(run).toHaveBeenCalledOnce();
  expect(all()).toMatchObject([{ status: 'failed', errorCode: 'NOT_FOUND' }]);
});

test('cancels waiting and running jobs', async () => {
  const { run, started } = controllable();
  const { create, all, settled, onEnd } = setUp(run);
  const queue = create();
  queue.start();
  queue.add({ kind: 'work', key: 'a' });
  queue.add({ kind: 'work', key: 'b' });
  void queue.cancel();
  await settled();
  expect(all().map(({ status }) => status)).toEqual(['cancelled', 'cancelled']);
  expect(started).toEqual(['a']);
  expect(onEnd).toHaveBeenCalledTimes(2);
});

test('continues interrupted work after a restart without repeating finished work', async () => {
  const { run, started, finish } = controllable();
  const { create, all, settled } = setUp(run);
  const first = create();
  first.start();
  first.add({ kind: 'work', key: 'a' });
  first.add({ kind: 'work', key: 'b' });
  finish('a');
  await vi.waitFor(() => expect(started).toEqual(['a', 'b']));
  await first.stop();
  await vi.waitFor(() => expect(all()[1]).toMatchObject({ status: 'queued', attempts: 0 }));

  const second = create();
  second.start();
  expect(started).toEqual(['a', 'b', 'b']);
  finish('b');
  await settled();
  expect(all().map(({ status }) => status)).toEqual(['done', 'done']);
});

test('gives up on a job that was running during repeated crashes', () => {
  const { db, create, all, onEnd } = setUp(() => Promise.resolve());
  db.insert(jobs)
    .values({ kind: 'work', key: 'a', payload: {}, status: 'running', attempts: 3 })
    .run();
  create().start();
  expect(all()).toMatchObject([{ status: 'failed', errorCode: 'INTERNAL' }]);
  expect(onEnd).toHaveBeenCalledOnce();
});
