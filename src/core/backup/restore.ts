import { existsSync } from 'node:fs';
import { chmod, mkdir, rm, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { restoreFolders } from '../../node-shared/restore-folders';
import type { BackupDetails } from '../../shared/domain/backup';
import { AppError } from '../../shared/errors';
import { copyFile } from '../db/content-store';
import { openDatabase, updateCopiesFolder } from '../db/database';
import { models, settings } from '../db/schema';
import { isAvailable } from '../models/models';
import { moveFile } from '../move-file';
import { databaseName, lastBackup, type Manifest, readManifest } from './manifest';

/** SQLite keeps new data in the first one until it is moved into the database. */
const sideFiles = [`${databaseName}-wal`, `${databaseName}-shm`];
const contentFolders = ['originals', 'languages'];

/** These settings suit a computer, not a library. */
const computerSettings = ['cpuThreads', 'device', 'modelMemoryLimitGb', 'contextSize', lastBackup];

interface RestoreOptions {
  dataFolder: string;
  migrationsFolder: string;
}

export async function inspectBackup(backup: string): Promise<BackupDetails> {
  const { createdAt, documentCount, files } = await readManifest(backup);
  return { createdAt, documentCount, size: files.reduce((sum, { size }) => sum + size, 0) };
}

/**
 * Copies a backup next to the library and checks all of it. The library itself is only replaced
 * by `finishRestore`, so a damaged backup changes nothing.
 */
export async function prepareRestore(
  backup: string,
  { dataFolder, migrationsFolder }: RestoreOptions,
  onProgress: (value: number) => void = () => undefined,
): Promise<void> {
  const incomplete = join(dataFolder, restoreFolders.incomplete);
  const manifest = await readManifest(backup);
  await rm(incomplete, { recursive: true, force: true });
  try {
    await createContentFolders(incomplete);
    await copyContents(backup, incomplete, manifest, onProgress);
    await checkDatabase(join(incomplete, databaseName), migrationsFolder, manifest);
    adoptComputer(join(incomplete, databaseName), migrationsFolder, dataFolder);
    await makeReady(incomplete, dataFolder);
  } catch (error) {
    await rm(incomplete, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/** Prepares to go back to the library that the last restored backup replaced. */
export async function prepareReturn({
  dataFolder,
  migrationsFolder,
}: RestoreOptions): Promise<void> {
  const previous = join(dataFolder, restoreFolders.previous);
  const file = join(previous, databaseName);
  if (!existsSync(file)) throw new AppError('NOT_FOUND');
  adoptComputer(file, migrationsFolder, dataFolder);
  await createContentFolders(previous);
  await rm(join(dataFolder, restoreFolders.ready), { recursive: true, force: true });
  await moveFile(previous, join(dataFolder, restoreFolders.ready));
}

/**
 * Puts a library that is ready in place and keeps the one that it replaces. Runs while nothing
 * uses the files. If it is interrupted, the next call continues where it stopped.
 */
export async function finishRestore(dataFolder: string): Promise<void> {
  const ready = join(dataFolder, restoreFolders.ready);
  if (!existsSync(ready)) return;
  const previous = join(dataFolder, restoreFolders.previous);
  await mkdir(previous, { recursive: true });
  const keep = async (name: string) => {
    const current = join(dataFolder, name);
    if (existsSync(current)) await moveFile(current, join(previous, name));
  };
  // A name that is no longer in the folder is in place already.
  if (existsSync(join(ready, databaseName))) {
    for (const name of [...sideFiles, databaseName]) await keep(name);
    await moveFile(join(ready, databaseName), join(dataFolder, databaseName));
  }
  for (const name of contentFolders) {
    if (!existsSync(join(ready, name))) continue;
    await keep(name);
    await moveFile(join(ready, name), join(dataFolder, name));
  }
  await rm(ready, { recursive: true, force: true });
}

async function createContentFolders(folder: string): Promise<void> {
  for (const name of contentFolders) await mkdir(join(folder, name), { recursive: true });
}

async function copyContents(
  backup: string,
  target: string,
  { files }: Manifest,
  onProgress: (value: number) => void,
): Promise<void> {
  const total = files.reduce((sum, { size }) => sum + size, 0);
  const disk = await statfs(target);
  if (disk.bavail * disk.bsize < total) throw new AppError('DISK_FULL');
  let done = 0;
  const onBytes = (bytes: number) => {
    done += bytes;
    onProgress(Math.min(done / total, 0.99));
  };
  for (const { path, size, hash } of files) {
    const source = join(backup, path);
    const copy = join(target, path);
    if (!existsSync(source)) throw new AppError('BACKUP_DAMAGED');
    await mkdir(dirname(copy), { recursive: true });
    const written = await copyFile(source, copy, { onBytes }).catch((error: unknown) => {
      const isFull = (error as NodeJS.ErrnoException).code === 'ENOSPC';
      throw new AppError(isFull ? 'DISK_FULL' : 'BACKUP_UNREADABLE', { cause: error });
    });
    if (written.size !== size || written.hash !== hash) throw new AppError('BACKUP_DAMAGED');
    if (path.startsWith('originals/')) await chmod(copy, 0o444);
  }
}

/** Updates the database as well, so that a library that this version cannot open is not used. */
async function checkDatabase(
  file: string,
  migrationsFolder: string,
  { files, missing }: Manifest,
): Promise<void> {
  const known = new Set([...files.map(({ hash }) => hash), ...missing]);
  try {
    const client = new BetterSqlite3(file, { fileMustExist: true });
    try {
      const isSound = client.pragma('integrity_check', { simple: true }) === 'ok';
      const hasReferences = (client.pragma('foreign_key_check') as unknown[]).length === 0;
      const isLibrary = client
        .prepare(`SELECT count(*) FROM sqlite_master WHERE name IN ('documents', 'messages')`)
        .pluck()
        .get();
      if (!isSound || !hasReferences || isLibrary !== 2) throw new AppError('BACKUP_DAMAGED');
      const used = client.prepare('SELECT DISTINCT blob_hash FROM document_versions').pluck().all();
      if (!(used as string[]).every((hash) => known.has(hash))) {
        throw new AppError('BACKUP_DAMAGED');
      }
    } finally {
      client.close();
    }
    openDatabase({ file, migrationsFolder }).$client.close();
  } catch (error) {
    if (error instanceof AppError && error.code === 'DATABASE_NEWER') {
      throw new AppError('BACKUP_NEWER');
    }
    throw new AppError('BACKUP_DAMAGED', { cause: error });
  }
  await rm(join(dirname(file), updateCopiesFolder), { recursive: true, force: true });
}

/** Keeps what belongs to this computer: its models and the settings for its hardware. */
function adoptComputer(file: string, migrationsFolder: string, dataFolder: string): void {
  const current = readComputer(join(dataFolder, databaseName));
  const db = openDatabase({ file, migrationsFolder });
  try {
    db.transaction((tx) => {
      const found = tx
        .select()
        .from(models)
        .all()
        .filter((model) => isAvailable(model))
        .filter(({ path, hash }) => !current.models.some((m) => m.path === path || m.hash === hash))
        .map((model) => {
          const hasDefault = current.models.some((m) => m.kind === model.kind && m.isDefault);
          return { ...model, isDefault: model.isDefault && !hasDefault };
        });
      tx.delete(models).run();
      for (const model of [...current.models, ...found]) {
        tx.insert(models)
          .values({ ...model, id: undefined })
          .run();
      }
      tx.delete(settings).where(inArray(settings.key, computerSettings)).run();
      for (const setting of current.settings) tx.insert(settings).values(setting).run();
    });
    db.$client.pragma('journal_mode = DELETE');
  } finally {
    db.$client.close();
  }
}

/** Finds nothing if the current library is damaged, which can be why a backup is needed. */
function readComputer(file: string): {
  models: (typeof models.$inferSelect)[];
  settings: (typeof settings.$inferSelect)[];
} {
  let client: BetterSqlite3.Database | undefined;
  try {
    client = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
    const db = drizzle(client);
    return {
      models: db.select().from(models).all(),
      settings: db.select().from(settings).where(inArray(settings.key, computerSettings)).all(),
    };
  } catch {
    return { models: [], settings: [] };
  } finally {
    client?.close();
  }
}

async function makeReady(folder: string, dataFolder: string): Promise<void> {
  // Only the library from before this backup is kept.
  await rm(join(dataFolder, restoreFolders.previous), { recursive: true, force: true });
  await rm(join(dataFolder, restoreFolders.ready), { recursive: true, force: true });
  await moveFile(folder, join(dataFolder, restoreFolders.ready));
}
