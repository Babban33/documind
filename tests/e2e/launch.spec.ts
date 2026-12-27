import { expect, test } from './application';

test('launches the main window', async ({ window }) => {
  await expect(window).toHaveTitle('DocuMind');
  await expect(window.getByRole('heading', { level: 1 })).toHaveText('DocuMind');
});
