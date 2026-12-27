import { expect, launch, test } from './application';

test('shows this computer and keeps the limits for models', async ({ userData }) => {
  let app = await launch(userData);
  let window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  // Windows checks the native libraries when they are loaded for the first time.
  await expect(window.getByText(/GB of .+ GB free/)).toBeVisible({ timeout: 45_000 });
  await window.getByLabel('Memory for models').selectOption('3 GB');
  await window.getByLabel('Run models on').selectOption('Processor');
  await window.getByLabel('Context size').selectOption('4096');
  await app.close();

  app = await launch(userData);
  window = await app.firstWindow();
  await window.getByRole('button', { name: 'Settings' }).click();
  await expect(window.getByLabel('Memory for models')).toHaveValue('3');
  await expect(window.getByLabel('Run models on')).toHaveValue('cpu');
  await expect(window.getByLabel('Context size')).toHaveValue('4096');
  await app.close();
});
