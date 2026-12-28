import { defineConfig } from '@playwright/test';

/** Tests the files that users receive. Run `npm run pack` first. */
export default defineConfig({
  testDir: './tests/packaged',
  timeout: 180_000,
  expect: { timeout: 60_000 },
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
});
