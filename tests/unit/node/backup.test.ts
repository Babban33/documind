import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { expect, onTestFinished, test, vi } from 'vitest';
import type { Manifest } from '../../../src/core/backup/manifest';
import {
  finishRestore,
  inspectBackup,
  prepareRestore,
  prepareReturn,
} from '../../../src/core/backup/restore';
import { ContentStore } from '../../../src/core/db/content-store';
import { openDatabase } from '../../../src/core/db/database';
import {
  citations,
  conversations,
  documents,
  jobs,
  messages,
  models,
  settings,
} from '../../../src/core/db/schema';
import { KeywordIndex } from '../../../src/core/search/keyword-index';
import type { ModelFacts } from '../../../src/shared/domain/models';
import { pagesParser, setUpLibrary } from './library-set-up';
import { temporaryFolder } from './temporary-folder';

const migrationsFolder = resolve(import.meta.dirname, '../../../drizzle');

function addModel(db: ReturnType<typeof openDatabase>, name: string, path: string, size = 5) {
  const metadata = {} as ModelFacts;
  const values = { kind: 'llm' as const, name, path, managed: false, hash: name, size, metadata };
  db.insert(models)
    .values({ ...values, isDefault: true })
    .run();
}

/** A library with two documents and a conversation, and a finished backup of it. */
async function setUp({ damage }: { damage?: (folder: string) => Promise<void> } = {}) {
  const set = await setUpLibrary({ parsers: pagesParser(), chunks: true, isStored: true });
  const { db, folder: dataFolder, backups } = set;
  await set.add(await set.write('rent.txt', 'The rent is 900 euros'));
  await set.add(await set.write('pets.txt', 'Dogs are allowed'));
  const conversationId = db
    .insert(conversations)
    .values({ title: 'Rent?', scope: { folderIds: [], documentIds: [] } })
    .returning()
    .get().id;
  const messageId = db
    .insert(messages)
    .values({ conversationId, role: 'assistant', content: '900 [[1]]', status: 'complete' })
    .returning()
    .get().id;
  db.insert(citations)
    .values({
      messageId,
      number: 1,
      documentId: 1,
      versionId: 1,
      versionNumber: 1,
      documentName: 'rent.txt',
      folderPath: '',
      location: { kind: 'page', page: 1 },
      excerpt: 'The rent is 900 euros',
    })
    .run();
  db.insert(settings)
    .values([
      { key: 'theme', value: 'dark' },
      { key: 'cpuThreads', value: 16 },
    ])
    .run();
  await damage?.(dataFolder);

  const target = temporaryFolder();
  await backups.start(target);
  expect(backups.state().progress).not.toBeNull();
  await vi.waitFor(() => expect(backups.state().progress).toBeNull(), { timeout: 10_000 });
  const [name = ''] = await readdir(target);
  return { ...set, dataFolder, target, backup: join(target, name) };
}

/** Restores as the application does: the old library is closed first. */
async function restore(set: Awaited<ReturnType<typeof setUp>>) {
  await prepareRestore(set.backup, { dataFolder: set.dataFolder, migrationsFolder });
  await set.close();
  await finishRestore(set.dataFolder);
}

function open(dataFolder: string) {
  const db = openDatabase({ file: join(dataFolder, 'library.db'), migrationsFolder });
  const store = new ContentStore(join(dataFolder, 'originals'));
  const close = () => void db.$client.close();
  onTestFinished(close);
  const names = () =>
    db
      .select({ name: documents.name })
      .from(documents)
      .all()
      .map((d) => d.name);
  return { db, store, close, names };
}

test('a restored library has its documents, search, conversations and citations', async () => {
  const set = await setUp();
  expect(set.backups.state()).toMatchObject({
    last: { folder: set.backup, missing: 0 },
    error: null,
  });
  expect(await inspectBackup(set.backup)).toMatchObject({ documentCount: 2 });
  // The backup needs nothing but its own files.
  expect((await readdir(set.backup)).sort()).toEqual([
    'backup.json',
    'languages',
    'library.db',
    'originals',
  ]);

  // The library changes after the backup.
  set.library.remove([1]);
  set.db.delete(conversations).run();
  set.db.update(settings).set({ value: 2 }).run();
  await set.add(await set.write('new.txt', 'Something new'));
  const model = join(set.source, 'own.gguf');
  await writeFile(model, 'model');
  addModel(set.db, 'own', model);

  const progress: number[] = [];
  await prepareRestore(set.backup, { dataFolder: set.dataFolder, migrationsFolder }, (value) =>
    progress.push(value),
  );
  // Nothing has changed until the application starts again.
  expect(
    set
      .documents()
      .map(({ name }) => name)
      .sort(),
  ).toEqual(['new.txt', 'pets.txt']);
  expect(progress.at(-1)).toBe(0.99);
  await set.close();
  await finishRestore(set.dataFolder);

  const restored = open(set.dataFolder);
  expect(restored.names()).toEqual(['rent.txt', 'pets.txt']);
  const found = new KeywordIndex(restored.db).search('rent', {}, 10);
  expect(found).toHaveLength(1);
  const [citation] = restored.db.select().from(citations).all();
  expect(citation).toMatchObject({ documentId: 1, excerpt: 'The rent is 900 euros' });
  const text = 'The rent is 900 euros';
  const hash = createHash('sha256').update(text).digest('hex');
  expect(await readFile(restored.store.pathOf(hash), 'utf8')).toBe(text);
  // The model and the settings for the hardware belong to this computer.
  expect(restored.db.select().from(models).all()).toMatchObject([{ name: 'own', isDefault: true }]);
  const stored = restored.db.select().from(settings).all();
  expect(stored).toContainEqual({ key: 'theme', value: 'dark' });
  expect(stored).toContainEqual({ key: 'cpuThreads', value: 2 });
  // The restored library does not continue to make the backup.
  expect(
    restored.db
      .select()
      .from(jobs)
      .all()
      .map(({ kind }) => kind),
  ).not.toContain('backup');
  restored.close();

  // The replaced library can be brought back, and the other way round.
  await prepareReturn({ dataFolder: set.dataFolder, migrationsFolder });
  await finishRestore(set.dataFolder);
  const before = open(set.dataFolder);
  expect(before.names().sort()).toEqual(['new.txt', 'pets.txt']);
  expect(await before.store.list()).toHaveLength(3);
  before.close();
  await prepareReturn({ dataFolder: set.dataFolder, migrationsFolder });
  await finishRestore(set.dataFolder);
  expect(open(set.dataFolder).names()).toEqual(['rent.txt', 'pets.txt']);
});

const flipByte = async (path: string, position: number) => {
  const content = await readFile(path);
  content[position] = (content[position] ?? 0) ^ 0xff;
  await rm(path, { force: true });
  await writeFile(path, content);
};

async function changeManifest(backup: string, change: (manifest: Manifest) => void) {
  const path = join(backup, 'backup.json');
  const manifest = JSON.parse(await readFile(path, 'utf8')) as Manifest;
  change(manifest);
  await writeFile(path, JSON.stringify(manifest));
}

/** Replaces the database and its hash, so that only its content can reveal the change. */
async function changeDatabase(backup: string, change: (path: string) => void | Promise<void>) {
  const path = join(backup, 'library.db');
  await change(path);
  const content = await readFile(path);
  await changeManifest(backup, ({ files }) => {
    const [file] = files;
    if (!file) throw new Error('The backup lists no files');
    Object.assign(file, {
      size: content.length,
      hash: createHash('sha256').update(content).digest('hex'),
    });
  });
}

const firstOriginal = async (backup: string) => {
  const manifest = JSON.parse(await readFile(join(backup, 'backup.json'), 'utf8')) as Manifest;
  return join(backup, manifest.files.find(({ path }) => path.startsWith('originals'))?.path ?? '');
};

const damages: [string, string, (backup: string) => Promise<void>][] = [
  ['no list of files', 'BACKUP_INVALID', (backup) => rm(join(backup, 'backup.json'))],
  [
    'half a list of files',
    'BACKUP_DAMAGED',
    async (backup) => {
      const path = join(backup, 'backup.json');
      await writeFile(path, (await readFile(path, 'utf8')).slice(0, -20));
    },
  ],
  ['no database', 'BACKUP_DAMAGED', (backup) => rm(join(backup, 'library.db'))],
  ['a changed database', 'BACKUP_DAMAGED', (backup) => flipByte(join(backup, 'library.db'), 9_000)],
  [
    'a changed document',
    'BACKUP_DAMAGED',
    async (backup) => flipByte(await firstOriginal(backup), 3),
  ],
  [
    'a missing document',
    'BACKUP_DAMAGED',
    async (backup) => rm(await firstOriginal(backup), { force: true }),
  ],
  [
    'a document that is not in the list',
    'BACKUP_DAMAGED',
    (backup) =>
      changeManifest(backup, ({ files }) => {
        files.pop();
      }),
  ],
  [
    'a path outside the library',
    'BACKUP_DAMAGED',
    (backup) =>
      changeManifest(backup, ({ files }) => {
        files.push({ path: 'originals/../../evil.db', size: 1, hash: 'a'.repeat(64) });
      }),
  ],
  [
    'damaged pages in the database',
    'BACKUP_DAMAGED',
    (backup) =>
      changeDatabase(backup, async (path) => {
        const content = await readFile(path);
        content.fill(0x5a, 4096 * 6, 4096 * 60);
        await writeFile(path, content);
      }),
  ],
  [
    'the database of another application',
    'BACKUP_DAMAGED',
    (backup) =>
      changeDatabase(backup, async (path) => {
        await rm(path);
        const other = new BetterSqlite3(path);
        other.exec('CREATE TABLE documents (a)');
        other.close();
      }),
  ],
  [
    'a newer format',
    'BACKUP_NEWER',
    (backup) => changeManifest(backup, (manifest) => Object.assign(manifest, { format: 2 })),
  ],
  [
    'a database of a newer version',
    'BACKUP_NEWER',
    (backup) =>
      changeDatabase(backup, (path) => {
        const client = new BetterSqlite3(path);
        client.exec(`INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('next', 9e12)`);
        client.close();
      }),
  ],
];

test('a damaged backup never replaces the library', async () => {
  const set = await setUp();
  const { dataFolder } = set;
  for (const [name, code, damage] of damages) {
    const backup = join(temporaryFolder(), 'copy');
    await cp(set.backup, backup, { recursive: true });
    await damage(backup);
    await expect(prepareRestore(backup, { dataFolder, migrationsFolder }), name).rejects.toEqual(
      expect.objectContaining({ code }),
    );
    expect(existsSync(join(dataFolder, 'restoring')), name).toBe(false);
    expect(existsSync(join(dataFolder, 'restored')), name).toBe(false);
  }
  await set.close();
  await finishRestore(dataFolder);
  const same = open(dataFolder);
  expect(same.names()).toEqual(['rent.txt', 'pets.txt']);
  expect(await same.store.list()).toHaveLength(2);
}, 30_000);

test('continues to replace the library after an interruption', async () => {
  // What was moved before the application stopped.
  const steps: [from: string, to: string][] = [
    ['library.db-wal', 'previous/library.db-wal'],
    ['library.db', 'previous/library.db'],
    ['restored/library.db', 'library.db'],
    ['originals', 'previous/originals'],
    ['restored/originals', 'originals'],
  ];
  const set = await setUp();
  set.library.remove([1]);
  await prepareRestore(set.backup, { dataFolder: set.dataFolder, migrationsFolder });
  // A copy of the folder while the library is open has the state after a crash.
  for (let done = 0; done <= steps.length; done += 1) {
    const dataFolder = join(temporaryFolder(), 'library');
    await cp(set.dataFolder, dataFolder, { recursive: true });
    expect(existsSync(join(dataFolder, 'library.db-wal'))).toBe(true);
    for (const [from, to] of steps.slice(0, done)) {
      await mkdir(dirname(join(dataFolder, to)), { recursive: true });
      await rename(join(dataFolder, from), join(dataFolder, to));
    }
    await finishRestore(dataFolder);
    const restored = open(dataFolder);
    expect(restored.names()).toEqual(['rent.txt', 'pets.txt']);
    expect(await restored.store.list()).toHaveLength(2);
    const previous = open(join(dataFolder, 'previous'));
    expect(previous.names()).toEqual(['pets.txt']);
    restored.close();
    previous.close();
  }
}, 30_000);

test('a backup restores a library that can no longer be opened', async () => {
  const set = await setUp();
  const { dataFolder } = set;
  await set.close();
  await writeFile(join(dataFolder, 'library.db'), 'This is not a database');
  await prepareRestore(set.backup, { dataFolder, migrationsFolder });
  await finishRestore(dataFolder);
  expect(open(dataFolder).names()).toEqual(['rent.txt', 'pets.txt']);
  await expect(prepareReturn({ dataFolder, migrationsFolder })).rejects.toMatchObject({
    code: 'DATABASE_FAILED',
  });
});

test('a damaged document does not prevent a backup of the others', async () => {
  const set = await setUp({
    damage: async (dataFolder) => {
      const store = new ContentStore(join(dataFolder, 'originals'));
      const [first = '', second = ''] = await store.list();
      await flipByte(store.pathOf(first), 2);
      await store.remove(second);
    },
  });
  expect(set.backups.state().last?.missing).toBe(2);
  await restore(set);
  const restored = open(set.dataFolder);
  expect(restored.names()).toEqual(['rent.txt', 'pets.txt']);
  expect(await restored.store.list()).toEqual([]);
});

test('a backup that cannot be finished leaves nothing behind', async () => {
  const set = await setUp();
  const { backups, dataFolder } = set;
  await expect(backups.start(dataFolder)).rejects.toMatchObject({ code: 'BACKUP_INSIDE' });
  await expect(backups.start(join(dataFolder, 'originals'))).rejects.toMatchObject({
    code: 'BACKUP_INSIDE',
  });
  await expect(backups.start(join(set.target, 'gone'))).rejects.toMatchObject({
    code: 'BACKUP_NOT_WRITTEN',
  });

  const target = temporaryFolder();
  await backups.start(target);
  await backups.cancel();
  expect(backups.state()).toMatchObject({ progress: null, error: null });
  expect(await readdir(target)).toEqual([]);

  // The drive is removed while the backup waits for other work.
  const drive = join(temporaryFolder(), 'drive');
  await mkdir(drive);
  await set.queue.stop();
  await backups.start(drive);
  await rm(drive, { recursive: true });
  set.queue.start();
  await vi.waitFor(() => expect(backups.state().progress).toBeNull(), { timeout: 10_000 });
  expect(backups.state().error?.code).toBe('BACKUP_NOT_WRITTEN');
  expect(existsSync(drive)).toBe(false);
});
