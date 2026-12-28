import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { executable, start } from './application';
import { checkEngine, findDocuments, useDocuments } from './checks';

test('the packaged application reads and finds documents, and keeps them', async () => {
  expect(existsSync(executable), 'Run `npm run pack` first').toBe(true);
  const userData = await mkdtemp(join(tmpdir(), 'documind-packaged-data-'));
  const args = [`--user-data-dir=${userData}`];

  const first = await start(executable, args);
  await useDocuments(first);
  await findDocuments(first);
  await checkEngine(first);
  await first.close();

  const second = await start(executable, args);
  await findDocuments(second);
  await second.close();

  const logs = await Promise.all(
    ['main', 'core', 'parser', 'ai'].map((name) =>
      readFile(join(userData, 'logs', `${name}.log`), 'utf8'),
    ),
  );
  expect(logs.join('').match(/.*"level":"error".*/g)).toBeNull();
  await rm(userData, { recursive: true, force: true, maxRetries: 5 });
});

test('the licences of all parts are next to the application', async () => {
  const read = (name: string) => readFile(join(executable, '..', name), 'utf8');
  expect(await read('LICENSES.chromium.html')).toContain('Chromium');
  const notices = await read('THIRD-PARTY-NOTICES.txt');
  for (const name of ['node-llama-cpp', 'tesseract.js-core', '@tesseract.js-data/eng', 'react']) {
    expect(notices).toMatch(new RegExp(`^${name} \\d`, 'm'));
  }
});
