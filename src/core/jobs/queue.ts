import { and, asc, desc, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';
import { AppError, type ErrorCode } from '../../shared/errors';
import type { JobStatus } from '../../shared/domain/documents';
import { isCancellation } from '../../node-shared/rpc';
import type { Database } from '../db/database';
import { jobs } from '../db/schema';

export const maximumAttempts = 3;
const finishedJobsToKeep = 500;
const progressIntervalMs = 250;
const temporaryErrors = new Set<ErrorCode>(['UNAVAILABLE', 'INTERNAL']);

export type Job = typeof jobs.$inferSelect;

export interface JobContext {
  signal: AbortSignal;
  /** Reports progress from 0 to 1. */
  progress: (value: number) => void;
}

export interface JobHandler {
  /** Jobs in the same lane share a limit on how many run at once. */
  lane: string;
  run: (job: Job, context: JobContext) => Promise<void>;
  /** Called once when the job can no longer succeed. */
  onEnd?: (job: Job, status: 'failed' | 'cancelled', code: ErrorCode | undefined) => void;
}

interface NewJob {
  kind: string;
  /** Two waiting jobs never have the same key. */
  key: string;
  documentId?: number;
  payload?: Record<string, unknown>;
  priority?: number;
}

interface QueueOptions {
  db: Database;
  handlers: Record<string, JobHandler>;
  laneLimit: (lane: string) => number;
  onChange: () => void;
  onUnexpectedError: (job: Job, error: unknown) => void;
  retryDelayMs?: number;
}

/** Runs background work from the database, so that it continues after a restart. */
export class JobQueue {
  readonly #options: QueueOptions;
  readonly #running = new Map<
    number,
    { lane: string; controller: AbortController; finished: Promise<void> }
  >();
  #paused = true;

  constructor(options: QueueOptions) {
    this.#options = options;
  }

  /** Puts interrupted jobs back in the queue and starts working. */
  start(): void {
    const { db } = this.#options;
    const interrupted = db.select().from(jobs).where(eq(jobs.status, 'running')).all();
    for (const job of interrupted) {
      // A job that was running at each of several crashes is probably what causes them.
      if (job.attempts >= maximumAttempts) this.#end(job, 'failed', 'INTERNAL');
      else db.update(jobs).set({ status: 'queued' }).where(eq(jobs.id, job.id)).run();
    }
    this.#prune();
    this.#paused = false;
    this.wake();
  }

  /**
   * Stops running jobs without losing them. They continue when the queue starts again.
   * Resolves when no job uses the database any more.
   */
  async stop(): Promise<void> {
    this.#paused = true;
    const running = [...this.#running.values()];
    for (const { controller } of running) controller.abort();
    await Promise.all(running.map(({ finished }) => finished));
  }

  /** Adds a job, unless the same work is already waiting or running. */
  add({ kind, key, documentId, payload = {}, priority = 0 }: NewJob): void {
    this.#options.db
      .insert(jobs)
      .values({ kind, key, documentId: documentId ?? null, payload, priority })
      .onConflictDoNothing()
      .run();
    this.#options.onChange();
    this.wake(this.#options.handlers[kind]?.lane);
  }

  /** Resolves when the running ones have ended. */
  async cancel(
    filter: { documentIds?: number[]; kinds?: string[]; key?: string } = {},
  ): Promise<void> {
    const active = this.#options.db
      .select()
      .from(jobs)
      .where(
        and(
          inArray(jobs.status, ['queued', 'running']),
          filter.documentIds ? inArray(jobs.documentId, filter.documentIds) : undefined,
          filter.kinds ? inArray(jobs.kind, filter.kinds) : undefined,
          filter.key === undefined ? undefined : eq(jobs.key, filter.key),
        ),
      )
      .all();
    const ending: Promise<void>[] = [];
    for (const job of active) {
      const running = this.#running.get(job.id);
      if (running) {
        running.controller.abort();
        ending.push(running.finished);
      } else {
        this.#end(job, 'cancelled', undefined);
      }
    }
    this.#options.onChange();
    await Promise.all(ending);
  }

  counts(): Record<JobStatus, number> {
    const rows = this.#options.db
      .select({ status: jobs.status, count: sql<number>`count(*)` })
      .from(jobs)
      .groupBy(jobs.status)
      .all();
    const counts = { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 };
    for (const { status, count } of rows) counts[status] = count;
    return counts;
  }

  /** Starts as many waiting jobs as the limits allow, in one lane or in all of them. */
  wake(onlyLane?: string): void {
    if (this.#paused) return;
    const lanes = Map.groupBy(
      Object.entries(this.#options.handlers),
      ([, handler]) => handler.lane,
    );
    for (const [lane, handlers] of lanes) {
      if (onlyLane !== undefined && lane !== onlyLane) continue;
      const active = [...this.#running.values()].filter((job) => job.lane === lane).length;
      const free = this.#options.laneLimit(lane) - active;
      if (free <= 0) continue;
      handlers
        .flatMap(([kind]) => this.#next(kind, free))
        .sort((a, b) => b.priority - a.priority || a.id - b.id)
        .slice(0, free)
        .forEach((job) => this.#start(job, lane));
    }
  }

  /** One query for each kind, because thousands of jobs of another kind can be waiting. */
  #next(kind: string, limit: number): Job[] {
    return this.#options.db
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.status, 'queued'),
          eq(jobs.kind, kind),
          notInArray(jobs.id, [...this.#running.keys()]),
        ),
      )
      .orderBy(desc(jobs.priority), asc(jobs.id))
      .limit(limit)
      .all();
  }

  #start(job: Job, lane: string): void {
    const handler = this.#options.handlers[job.kind];
    if (!handler) return;
    const controller = new AbortController();
    const { promise: finished, resolve } = Promise.withResolvers<void>();
    this.#running.set(job.id, { lane, controller, finished });
    void this.#run(job, handler, controller).then(resolve);
  }

  async #run(job: Job, handler: JobHandler, controller: AbortController): Promise<void> {
    const { db, onChange, onUnexpectedError, retryDelayMs = 1000 } = this.#options;
    const attempts = job.attempts + 1;
    db.update(jobs)
      .set({ status: 'running', attempts, startedAt: new Date(), progress: 0 })
      .where(eq(jobs.id, job.id))
      .run();
    onChange();

    let lastProgress = 0;
    const progress = (value: number) => {
      const now = Date.now();
      if (now - lastProgress < progressIntervalMs) return;
      lastProgress = now;
      db.update(jobs).set({ progress: value }).where(eq(jobs.id, job.id)).run();
      onChange();
    };

    let delay = 0;
    try {
      await handler.run({ ...job, attempts }, { signal: controller.signal, progress });
      db.update(jobs)
        .set({ status: 'done', progress: 1, finishedAt: new Date(), errorCode: null })
        .where(eq(jobs.id, job.id))
        .run();
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'INTERNAL';
      if (this.#paused) {
        // Shutting down is not a failed attempt.
        this.#requeue(job, job.attempts);
      } else if (controller.signal.aborted || isCancellation(error)) {
        this.#end(job, 'cancelled', undefined);
      } else if (temporaryErrors.has(code) && attempts < maximumAttempts) {
        if (code === 'INTERNAL') onUnexpectedError(job, error);
        this.#requeue(job, attempts);
        delay = retryDelayMs * attempts;
      } else {
        if (code === 'INTERNAL') onUnexpectedError(job, error);
        this.#end(job, 'failed', code);
      }
    }
    // Keep the slot while waiting, so that a failing job is not started again at once.
    if (delay > 0 && !this.#paused) await new Promise((resolve) => setTimeout(resolve, delay));
    this.#running.delete(job.id);
    onChange();
    this.wake(handler.lane);
  }

  #requeue(job: Job, attempts: number): void {
    this.#options.db
      .update(jobs)
      .set({ status: 'queued', attempts })
      .where(eq(jobs.id, job.id))
      .run();
  }

  #end(job: Job, status: 'failed' | 'cancelled', code: ErrorCode | undefined): void {
    this.#options.db
      .update(jobs)
      .set({ status, errorCode: code ?? null, finishedAt: new Date() })
      .where(eq(jobs.id, job.id))
      .run();
    this.#options.handlers[job.kind]?.onEnd?.(job, status, code);
  }

  #prune(): void {
    const { db } = this.#options;
    const finished = notInArray(jobs.status, ['queued', 'running']);
    const oldestToKeep = db
      .select({ id: jobs.id })
      .from(jobs)
      .where(finished)
      .orderBy(desc(jobs.id))
      .limit(1)
      .offset(finishedJobsToKeep)
      .get();
    if (oldestToKeep) {
      db.delete(jobs)
        .where(and(finished, lt(jobs.id, oldestToKeep.id + 1)))
        .run();
    }
  }
}
