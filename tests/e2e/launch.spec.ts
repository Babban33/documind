import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test('launches an isolated window', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'documind-e2e-'));
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userData}`] });
  try {
    const window = await app.firstWindow();
    await expect(window).toHaveTitle('DocuMind');
    await expect(window.getByRole('heading', { level: 1 })).toHaveText('DocuMind');

    const nodeGlobals = await window.evaluate(
      `[typeof require, typeof process, typeof module].join()`,
    );
    expect(nodeGlobals).toBe('undefined,undefined,undefined');
  } finally {
    await app.close();
    await rm(userData, { recursive: true, force: true, maxRetries: 5 });
  }
});
