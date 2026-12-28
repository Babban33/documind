import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { start } from './application';
import { checkEngine, findDocuments, useDocuments } from './checks';

/*
 * Installs, updates and removes DocuMind on this computer, and uses its normal data folder. So this
 * only runs where nothing can be lost: on the empty computers of CI.
 */
test.skip(!process.env['DOCUMIND_TEST_INSTALL'], 'Changes the computer that it runs on');

const release = resolve(import.meta.dirname, '../../release');
/** Where the workflow puts the newer version. */
const update = join(release, 'update');
const isWindows = process.platform === 'win32';
const run = (file: string, ...args: string[]) => execFileSync(file, args, { stdio: 'inherit' });

const programFolder = join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'DocuMind');
const program = isWindows ? join(programFolder, 'DocuMind.exe') : '/usr/bin/documind';
const data = isWindows
  ? join(process.env['APPDATA'] ?? '', 'DocuMind')
  : join(homedir(), '.config', 'DocuMind');

function installer(folder: string): string {
  const name = readdirSync(folder).find((file) => file.endsWith(isWindows ? '.exe' : '.deb'));
  if (!name) throw new Error(`There is no installer in ${folder}`);
  return join(folder, name);
}

function install(folder: string): void {
  if (isWindows) run(installer(folder), '/S');
  else run('sudo', 'apt-get', 'install', '--yes', installer(folder));
}

const versionOf = async (app: Awaited<ReturnType<typeof start>>) =>
  (await app.request<{ version: string }>('app.info')).version;

test('a new installation works, and an update and a removal keep the documents', async () => {
  expect(existsSync(data)).toBe(false);
  install(release);
  const first = await start(program);
  expect(await versionOf(first)).toBe('0.1.0');
  await useDocuments(first);
  await checkEngine(first);
  await first.close();
  expect(existsSync(join(data, 'library', 'library.db'))).toBe(true);

  install(update);
  const updated = await start(program);
  expect(await versionOf(updated)).toBe('0.1.1');
  await findDocuments(updated);
  await updated.close();

  if (isWindows) run(join(programFolder, 'Uninstall DocuMind.exe'), '/S');
  else run('sudo', 'apt-get', 'purge', '--yes', 'documind');
  await expect.poll(() => existsSync(program)).toBe(false);
  expect(existsSync(join(data, 'library', 'library.db'))).toBe(true);
});

test('the AppImage starts without an installation', async () => {
  test.skip(isWindows, 'Only for Linux');
  const name = readdirSync(release).find((file) => file.endsWith('.AppImage')) ?? '';
  const app = await start(join(release, name), [`--user-data-dir=${test.info().outputDir}`]);
  await checkEngine(app);
  await app.close();
});
