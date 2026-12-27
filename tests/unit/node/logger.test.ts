import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createLogger } from '../../../src/node-shared/logger';
import { AppError } from '../../../src/shared/errors';
import { temporaryFolder } from './temporary-folder';

test('records the type, code and position of an error but not its message', () => {
  const folder = temporaryFolder();
  const cause = Object.assign(new Error("ENOENT: 'C:\\Users\\someone\\divorce.pdf'"), {
    code: 'ENOENT',
  });
  createLogger(folder, 'core').error('job-failed', new AppError('INTERNAL', { cause }), {
    kind: 'extract',
  });

  const text = readFileSync(join(folder, 'core.log'), 'utf8');
  expect(text).not.toMatch(/divorce|someone/);
  expect(JSON.parse(text)).toMatchObject({
    level: 'error',
    event: 'job-failed',
    kind: 'extract',
    code: 'INTERNAL',
    cause: expect.stringContaining('ENOENT') as string,
  });
});

test('limits the size of the logs', () => {
  const folder = temporaryFolder();
  const log = createLogger(folder, 'main');
  for (let i = 0; i < 6; i += 1) {
    writeFileSync(join(folder, 'main.log'), 'x'.repeat(1024 * 1024));
    log.info('started');
  }
  expect(readdirSync(folder).sort()).toEqual([
    'main.log',
    'main.log.1',
    'main.log.2',
    'main.log.3',
  ]);
});
