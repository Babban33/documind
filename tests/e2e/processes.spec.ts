import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './application';

const processIds = (app: ElectronApplication, name: string) =>
  app.evaluate(
    ({ app: electronApp }, serviceName) =>
      electronApp
        .getAppMetrics()
        .filter((metric) => metric.name === `DocuMind ${serviceName}`)
        .map((metric) => metric.pid),
    name,
  );

const checkPrivacy = (window: Page) => window.evaluate(`documind.request('privacy.check', {})`);
const allBlocked = { ok: true, value: { main: true, core: true, parser: true, ai: true } };

test('every process refuses network connections', async ({ window }) => {
  expect(await checkPrivacy(window)).toEqual(allBlocked);
});

test('the application survives a crash of each background process', async ({ app, window }) => {
  expect(await checkPrivacy(window)).toEqual(allBlocked);

  for (const name of ['ai', 'parser-1', 'core']) {
    const [pid] = await processIds(app, name);
    if (pid === undefined) throw new Error(`The ${name} process is not running`);
    process.kill(pid, 'SIGKILL');
    await expect.poll(async () => (await processIds(app, name)).includes(pid)).toBe(false);
    await expect.poll(() => checkPrivacy(window), { timeout: 15_000 }).toEqual(allBlocked);
  }
  await expect(window.getByRole('heading', { level: 1 })).toBeVisible();
});

test('closing the application ends every process', async ({ app, window }) => {
  expect(await checkPrivacy(window)).toEqual(allBlocked);
  const pids = (
    await Promise.all(['ai', 'parser-1', 'core'].map((name) => processIds(app, name)))
  ).flat();
  expect(pids).toHaveLength(3);

  await app.close();
  const isRunning = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await expect.poll(() => pids.filter(isRunning)).toEqual([]);
});
