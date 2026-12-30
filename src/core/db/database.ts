import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as sqliteVec from 'sqlite-vec';
import { AppError } from '../../shared/errors';
import * as schema from './schema';

const backupsToKeep = 3;
/** Inside the folder of the database. */
export const updateCopiesFolder = 'migration-backups';

export type Database = BetterSQLite3Database<typeof schema> & { $client: BetterSqlite3.Database };

interface DatabaseOptions {
  file: string;
  migrationsFolder: string;
}

/** Native files cannot be loaded from inside the packaged application archive. */
function vectorExtensionPath(): string {
  return sqliteVec.getLoadablePath().replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
}

function countAppliedMigrations(client: BetterSqlite3.Database): number {
  const exists = client
    .prepare(`SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'`)
    .get();
  if (!exists) return 0;
  return client.prepare('SELECT count(*) FROM __drizzle_migrations').pluck().get() as number;
}

function backUp(client: BetterSqlite3.Database, file: string): void {
  const folder = join(dirname(file), updateCopiesFolder);
  mkdirSync(folder, { recursive: true });
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  client.prepare('VACUUM INTO ?').run(join(folder, name));
  const outdated = readdirSync(folder).sort().slice(0, -backupsToKeep);
  for (const backup of outdated) rmSync(join(folder, backup));
}

/** Opens the database and brings it up to date. A failed update leaves the data as it was. */
export function openDatabase({ file, migrationsFolder }: DatabaseOptions): Database {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const isNew = file === ':memory:' || !existsSync(file);

  let client: BetterSqlite3.Database | undefined;
  try {
    client = new BetterSqlite3(file);
    client.loadExtension(vectorExtensionPath());
    client.pragma('journal_mode = WAL');
    client.pragma('synchronous = NORMAL');
    client.pragma('foreign_keys = ON');
    client.pragma('busy_timeout = 5000');
    // Overwrites what is deleted. Otherwise, the text of a removed document stays in the file, and
    // in its backups, until something else needs the space.
    client.pragma('secure_delete = ON');

    const available = readMigrationFiles({ migrationsFolder }).length;
    const applied = countAppliedMigrations(client);
    if (applied > available) throw new AppError('DATABASE_NEWER');
    if (applied < available && !isNew) backUp(client, file);

    const database = drizzle(client, { schema });
    migrate(database, { migrationsFolder });
    return database;
  } catch (error) {
    client?.close();
    if (error instanceof AppError) throw error;
    throw new AppError('DATABASE_FAILED', { cause: error });
  }
}

const mappedBytes = 2 ** 31;
const mappedPages = new WeakMap<Database, number>();

/**
 * Lets SQLite read the file without copying it, which makes a search through all vectors three
 * times faster. SQLite only maps the part that exists at that moment, so repeat this after the
 * file has grown.
 */
export function mapFile(db: Database): void {
  const pages = db.$client.pragma('page_count', { simple: true }) as number;
  if (pages <= (mappedPages.get(db) ?? 0) * 1.05) return;
  mappedPages.set(db, pages);
  db.$client.pragma('mmap_size = 0');
  db.$client.pragma(`mmap_size = ${mappedBytes}`);
}
