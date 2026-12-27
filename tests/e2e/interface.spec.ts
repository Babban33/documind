import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './application';

const areas = ['Home', 'Library', 'Chat', 'Search', 'Analytics', 'Settings'];

async function findProblems(window: Page) {
  // The usual mode opens a second page, which the application refuses.
  const { violations } = await new AxeBuilder({ page: window }).setLegacyMode().analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' ')}`);
}

test('every area opens with the keyboard and passes accessibility checks', async ({ window }) => {
  const theme = (value: string) =>
    window.evaluate(`documind.request('settings.update', { theme: '${value}' })`);

  for (const value of ['light', 'dark']) {
    await theme(value);
    for (const name of areas) {
      const button = window.getByRole('navigation').getByRole('button', { name });
      await button.focus();
      await window.keyboard.press('Enter');
      await expect(window.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(button).toHaveAttribute('aria-current', 'page');
      expect(await findProblems(window), `${name}, ${value}`).toEqual([]);
    }
  }
});

test('the theme follows the setting', async ({ window }) => {
  await window.getByRole('button', { name: 'Settings' }).click();
  const background = () => window.evaluate('getComputedStyle(document.body).backgroundColor');
  await window.getByLabel('Theme').selectOption('light');
  await expect.poll(background).toBe('rgb(248, 250, 252)');
  await window.getByLabel('Theme').selectOption('dark');
  await expect.poll(background).toBe('rgb(18, 22, 31)');
});

test('the interface loads everything locally and without policy violations', async ({
  app,
  window,
}) => {
  const messages: string[] = [];
  window.on('console', (message) => messages.push(message.text()));
  await expect(window.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  // Pages cannot navigate, so the main process reloads the window.
  const loaded = window.waitForEvent('load');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.reload());
  await loaded;
  for (const name of areas) await window.getByRole('button', { name }).click();
  await expect(window.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

  expect(messages).toEqual([]);
  const hasFont = `document.fonts.ready.then(() => document.fonts.check('14px "Inter Variable"'))`;
  expect(await window.evaluate(hasFont)).toBe(true);
  const sources = await window.evaluate(
    `performance.getEntriesByType('resource').map((entry) => new URL(entry.name).protocol)`,
  );
  expect(new Set(sources as string[])).toEqual(new Set(['app:']));
});
