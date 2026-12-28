import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { BackupState } from '../../shared/domain/backup';
import { AppError, describeError } from '../../shared/errors';
import { type ContentStore, copyFile, hashFile } from '../db/content-store';
import type { Database } from '../db/database';
import { blobs, jobs, settings } from '../db/schema';
import type { Job, JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { moveFile } from '../move-file';
import {
  type BackupFile,
  createManifest,
  databaseName,
  lastBackup,
  manifestName,
} from './manifest';

const kind = 'backup';
/** Database pages that are copied before other work gets its turn. */
const pagesAtOnce = 2_000;

interface BackupsOptions {
  db: Database;
  store: ContentStore;
  dataFolder: string;
  queue: () => JobQueue;
}

/** Copies the library to a folder that the user chose, while DocuMind can still be used. */
export class Backups {
  readonly #options: BackupsOptions;

  constructor(options: BackupsOptions) {
    this.#options = options;
  }

  /** Files are neither added nor deleted while this runs, because it shares their lane. */
  readonly job: JobHandler = {
    lane: 'files',
    run: async (job, context) => {
      const target = targetOf(job);
      const incomplete = `${target} (incomplete)`;
      try {
        await rm(incomplete, { recursive: true, force: true });
        await mkdir(incomplete);
        const missing = await this.#write(incomplete, job.createdAt, context);
        await moveFile(incomplete, target);
        this.#remember({ createdAt: job.createdAt.getTime(), folder: target, missing });
      } catch (error) {
        await rm(incomplete, { recursive: true, force: true }).catch(() => undefined);
        throw toBackupError(error);
      }
    },
  };

  async start(folder: string): Promise<void> {
    const { dataFolder, queue, db } = this.#options;
    const inside = relative(resolve(dataFolder), resolve(folder));
    if (inside === '' || !/^\.\.|^[a-z]:|^[\\/]/i.test(inside)) throw new AppError('BACKUP_INSIDE');
    const [disk, database] = await Promise.all([
      statfs(folder),
      stat(join(dataFolder, databaseName)),
    ]).catch((error: unknown) => {
      throw toBackupError(error);
    });
    const files = db.select({ size: blobs.size }).from(blobs).all();
    const needed = files.reduce((sum, { size }) => sum + size, database.size);
    if (disk.bavail * disk.bsize < needed) throw new AppError('DISK_FULL');
    const path = join(folder, `DocuMind backup ${timeInName(new Date())}`);
    queue().add({ kind, key: kind, payload: { path }, priority: 10 });
  }

  cancel(): Promise<void> {
    return this.#options.queue().cancel({ key: kind });
  }

  state(): BackupState {
    const { db } = this.#options;
    const active = db
      .select()
      .from(jobs)
      .where(and(eq(jobs.kind, kind), inArray(jobs.status, ['queued', 'running'])))
      .get();
    const newest = db.select().from(jobs).where(eq(jobs.kind, kind)).orderBy(desc(jobs.id)).get();
    const last = db.select().from(settings).where(eq(settings.key, lastBackup)).get();
    return {
      progress: active ? active.progress : null,
      last: (last?.value ?? null) as BackupState['last'],
      error:
        newest?.status === 'failed'
          ? describeError((newest.errorCode ?? 'INTERNAL') as Parameters<typeof describeError>[0])
          : null,
    };
  }

  /** Returns how many stored files could not be copied. */
  async #write(folder: string, createdAt: Date, { signal, progress }: JobContext): Promise<number> {
    const { db, store, dataFolder } = this.#options;
    const databaseSize = (await stat(join(dataFolder, databaseName))).size;
    const stored = db.select({ size: blobs.size }).from(blobs).all();
    const total = stored.reduce((sum, { size }) => sum + size, databaseSize);
    let done = 0;
    const count = (bytes: number) => {
      done += bytes;
      // The size of the database can change in the meantime.
      progress(Math.min(done / total, 0.99));
    };

    const copy = join(folder, databaseName);
    await db.$client.backup(copy, {
      progress: ({ totalPages, remainingPages }) => {
        signal.throwIfAborted();
        if (totalPages > 0) progress((1 - remainingPages / totalPages) * (databaseSize / total));
        return pagesAtOnce;
      },
    });
    done = databaseSize;
    const { hashes, documentCount } = finishCopy(copy);
    const files: BackupFile[] = [
      { path: databaseName, size: (await stat(copy)).size, hash: await hashFile(copy, signal) },
    ];

    const languages = join(dataFolder, 'languages');
    await mkdir(join(folder, 'languages'));
    for (const name of await readdir(languages).catch(() => [])) {
      if (!name.endsWith('.traineddata')) continue;
      const path = `languages/${name}`;
      const written = await copyFile(join(languages, name), join(folder, path), { signal });
      files.push({ path, ...written });
    }

    const missing: string[] = [];
    for (const hash of hashes) {
      signal.throwIfAborted();
      const path = `originals/${hash.slice(0, 2)}/${hash}`;
      const target = join(folder, path);
      const source = store.pathOf(hash);
      if (!existsSync(source)) {
        missing.push(hash);
        continue;
      }
      await mkdir(dirname(target), { recursive: true });
      const written = await copyFile(source, target, { signal, onBytes: count });
      if (written.hash === hash) {
        files.push({ path, ...written });
      } else {
        // The rest of the library is still worth keeping.
        missing.push(hash);
        await rm(target);
      }
    }
    const manifest = createManifest({
      createdAt: createdAt.getTime(),
      documentCount,
      files,
      missing,
    });
    await writeFile(join(folder, manifestName), JSON.stringify(manifest));
    return missing.length;
  }

  #remember(value: BackupState['last']): void {
    this.#options.db
      .insert(settings)
      .values({ key: lastBackup, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } })
      .run();
  }
}

/** Makes the copy independent of other files, and lists the stored documents that it needs. */
function finishCopy(file: string): { hashes: string[]; documentCount: number } {
  const client = new BetterSqlite3(file);
  try {
    client.pragma('journal_mode = DELETE');
    // Otherwise the restored library would continue to make this backup.
    client.prepare('DELETE FROM jobs WHERE kind = ?').run(kind);
    return {
      hashes: client
        .prepare('SELECT DISTINCT blob_hash FROM document_versions ORDER BY blob_hash')
        .pluck()
        .all() as string[],
      documentCount: client.prepare('SELECT count(*) FROM documents').pluck().get() as number,
    };
  } finally {
    client.close();
  }
}

function targetOf({ payload }: Job): string {
  const { path } = payload;
  if (typeof path !== 'string' || basename(path) === '') throw new Error('A backup has no folder');
  return path;
}

/** Local time without colons, which Windows does not allow in names. */
function timeInName(time: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const date = [time.getFullYear(), two(time.getMonth() + 1), two(time.getDate())].join('-');
  return `${date} ${[time.getHours(), time.getMinutes(), time.getSeconds()].map(two).join('.')}`;
}

function toBackupError(error: unknown): unknown {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (error instanceof AppError || typeof code !== 'string') return error;
  const isFull = code === 'ENOSPC' || code === 'SQLITE_FULL';
  if (isFull) return new AppError('DISK_FULL', { cause: error });
  if (/^(E[A-Z]+|SQLITE_(IOERR|CANTOPEN|READONLY).*)$/.test(code)) {
    return new AppError('BACKUP_NOT_WRITTEN', { cause: error });
  }
  return error;
}
