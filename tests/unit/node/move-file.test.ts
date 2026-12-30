import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { moveFile } from '../../../src/core/move-file';
import { temporaryFolder } from './temporary-folder';

const failure = (code: string) => Object.assign(new Error(code), { code });

test('waits until another program lets go of the file', async () => {
  const folder = temporaryFolder();
  const [source, target] = [join(folder, 'new'), join(folder, 'stored')];
  writeFileSync(source, 'content');
  const move = vi
    .fn(rename)
    .mockRejectedValueOnce(failure('EPERM'))
    .mockRejectedValueOnce(failure('EBUSY'));

  await moveFile(source, target, { move, pauseMs: 1 });

  expect(move).toHaveBeenCalledTimes(3);
  expect(readFileSync(target, 'utf8')).toBe('content');
  expect(existsSync(source)).toBe(false);
});

test('gives up after some time, and at once if waiting cannot help', async () => {
  const locked = vi.fn(rename).mockRejectedValue(failure('EACCES'));
  await expect(moveFile('a', 'b', { move: locked, pauseMs: 0 })).rejects.toThrow('EACCES');
  expect(locked).toHaveBeenCalledTimes(10);

  const full = vi.fn(rename).mockRejectedValue(failure('ENOSPC'));
  await expect(moveFile('a', 'b', { move: full, pauseMs: 0 })).rejects.toThrow('ENOSPC');
  expect(full).toHaveBeenCalledTimes(1);
});
