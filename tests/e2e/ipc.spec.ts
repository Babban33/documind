import { join } from 'node:path';
import { expect, test } from './application';

const preload = join(process.cwd(), 'out/preload/index.cjs');

test('answers a valid request', async ({ window }) => {
  const result = await window.evaluate(`documind.request('app.info', {})`);
  expect(result).toMatchObject({ ok: true, value: { platform: process.platform } });
});

test('exposes only the documented API', async ({ window }) => {
  expect(await window.evaluate('Object.keys(documind).sort()')).toEqual([
    'importDropped',
    'onEvent',
    'request',
  ]);
});

test('rejects requests that are not valid', async ({ window }) => {
  const invalid = { ok: false, error: { code: 'INVALID_REQUEST' } };
  expect(await window.evaluate(`documind.request('files.read', {})`)).toMatchObject(invalid);
  expect(
    await window.evaluate(`documind.request('app.info', { path: '/etc/passwd' })`),
  ).toMatchObject(invalid);
});

test('rejects requests from any other window', async ({ app, window }) => {
  await expect(window).toHaveTitle('DocuMind');
  const result = await app.evaluate(async ({ BrowserWindow }, preloadPath) => {
    const other = new BrowserWindow({ show: false, webPreferences: { preload: preloadPath } });
    await other.loadURL('app://documind/index.html');
    const answer: unknown = await other.webContents.executeJavaScript(
      `documind.request('app.info', {})`,
    );
    other.destroy();
    return answer;
  }, preload);
  expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
});
