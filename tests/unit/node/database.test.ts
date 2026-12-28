import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vitest';
import { openDatabase, type Database } from '../../../src/core/db/database';
import { blobs, chunks, documents, documentVersions, segments } from '../../../src/core/db/schema';
import { setUpSearch } from './search-set-up';
import { temporaryFolder } from './temporary-folder';

const migrationsFolder = resolve(import.meta.dirname, '../../../drizzle');

function open(file: string, folder = migrationsFolder): Database {
  const db = openDatabase({ file, migrationsFolder: folder });
  onTestFinished(() => void db.$client.close());
  return db;
}

function addDocument(db: Database, text: string) {
  const location = { kind: 'page' as const, page: 1 };
  db.insert(blobs)
    .values({ hash: 'a'.repeat(64), size: 1 })
    .onConflictDoNothing()
    .run();
  const document = db
    .insert(documents)
    .values({
      name: 'a.txt',
      type: 'txt',
      sourcePath: '/a.txt',
      sourceSize: 1,
      sourceModifiedAt: 1,
    })
    .returning()
    .get();
  const version = db
    .insert(documentVersions)
    .values({ documentId: document.id, number: 1, blobHash: 'a'.repeat(64) })
    .returning()
    .get();
  const segment = db
    .insert(segments)
    .values({ versionId: version.id, ordinal: 0, text, location })
    .returning()
    .get();
  db.insert(chunks)
    .values({
      versionId: version.id,
      documentId: document.id,
      segmentId: segment.id,
      ordinal: 0,
      start: 0,
      end: text.length,
      text,
      hash: 'h',
      location,
    })
    .run();
  return document;
}

/** Copies the migrations and adds one more. */
function migrationsWith(folder: string, sql: string): string {
  const target = join(folder, 'migrations');
  cpSync(migrationsFolder, target, { recursive: true });
  const journalFile = join(target, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
    entries: { idx: number; when: number; tag: string }[];
  };
  const last = journal.entries.at(-1);
  if (!last) throw new Error('There are no migrations');
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '9999_next' });
  writeFileSync(journalFile, JSON.stringify(journal));
  writeFileSync(join(target, '9999_next.sql'), sql);
  return target;
}

const search = (db: Database, query: string) =>
  db.$client.prepare('SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH ?').all(query);

test('keeps data after closing and opening again', () => {
  const file = join(temporaryFolder(), 'library.db');
  const first = openDatabase({ file, migrationsFolder });
  addDocument(first, 'Annual revenue');
  first.$client.close();

  expect(open(file).select().from(documents).all()).toHaveLength(1);
});

test('keeps the keyword index in step with the chunks', () => {
  const db = open(':memory:');
  const document = addDocument(db, 'The quarterly résumé of revenues');
  expect(search(db, 'revenue')).toHaveLength(1);
  expect(search(db, 'resume')).toHaveLength(1);

  db.update(chunks).set({ text: 'Something else' }).run();
  expect(search(db, 'revenue')).toHaveLength(0);
  expect(search(db, 'something')).toHaveLength(1);

  db.delete(documents).where(eq(documents.id, document.id)).run();
  expect(search(db, 'something')).toHaveLength(0);
  expect(db.select().from(chunks).all()).toHaveLength(0);
  db.$client.exec(`INSERT INTO chunks_fts (chunks_fts) VALUES ('integrity-check')`);
});

test('loads the vector extension', () => {
  expect(open(':memory:').$client.prepare('SELECT vec_version()').pluck().get()).toBe('v0.1.9');
});

test('backs up the library before an update', () => {
  const folder = temporaryFolder();
  const file = join(folder, 'library.db');
  openDatabase({ file, migrationsFolder }).$client.close();
  expect(existsSync(join(folder, 'migration-backups'))).toBe(false);

  open(file, migrationsWith(folder, 'CREATE TABLE extra (id INTEGER);'));
  expect(readdirSync(join(folder, 'migration-backups'))).toHaveLength(1);
});

test('leaves the library usable when an update fails', () => {
  const folder = temporaryFolder();
  const file = join(folder, 'library.db');
  const before = openDatabase({ file, migrationsFolder });
  addDocument(before, 'Annual revenue');
  before.$client.close();

  const broken = migrationsWith(
    folder,
    'DROP TABLE chunks;\n--> statement-breakpoint\nINSERT INTO missing VALUES (1);',
  );
  expect(() => openDatabase({ file, migrationsFolder: broken })).toThrow(
    expect.objectContaining({ code: 'DATABASE_FAILED' }),
  );
  expect(search(open(file), 'revenue')).toHaveLength(1);
});

test('refuses a library from a newer version', () => {
  const folder = temporaryFolder();
  const file = join(folder, 'library.db');
  openDatabase({
    file,
    migrationsFolder: migrationsWith(folder, 'CREATE TABLE extra (id INTEGER);'),
  }).$client.close();
  expect(() => openDatabase({ file, migrationsFolder })).toThrow(
    expect.objectContaining({ code: 'DATABASE_NEWER' }),
  );
});

test('reports a damaged library without changing it', () => {
  const file = join(temporaryFolder(), 'library.db');
  const damaged = 'This is not a database. '.repeat(100);
  writeFileSync(file, damaged);
  expect(() => openDatabase({ file, migrationsFolder })).toThrow(
    expect.objectContaining({ code: 'DATABASE_FAILED' }),
  );
  expect(readFileSync(file, 'utf8')).toBe(damaged);
});

test('the text of a removed document does not stay in the file', () => {
  const file = join(temporaryFolder(), 'library.db');
  const { db, add } = setUpSearch(file);
  const text = (name: string) => `The ${name} gate code has nine digits and nobody may know it.`;
  // More than one page of the database, so that whole pages become free.
  const removed = add({ pages: Array.from({ length: 60 }, () => text('first').repeat(20)) });
  add({ pages: [text('second')] });
  const contains = (name: string) => {
    db.$client.pragma('wal_checkpoint(TRUNCATE)');
    return readFileSync(file).includes(text(name));
  };
  expect(contains('first')).toBe(true);
  db.$client.prepare('DELETE FROM documents WHERE id = ?').run(removed);
  expect(contains('first')).toBe(false);
  expect(contains('second')).toBe(true);
});
