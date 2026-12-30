import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildDocx, paragraph } from '../unit/node/docx-builder';
import { choose, expect, launch, test as base } from './application';

/** This word is in every name, text, question and search, and in nothing else. */
const secret = 'zebraquartz';

const test = base.extend<{ files: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  files: async ({}, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), `documind-${secret}-`)));
    const write = (name: string, content: string | Buffer) =>
      writeFile(join(folder, `${secret} ${name}`), content);
    await write('notes.txt', `The code word is ${secret}.\n<img src=x onerror="alert(1)">`);
    await write('broken.pdf', `%PDF-1.7 ${secret}`);
    await write('fake.png', `This is ${secret}, not a picture.`);
    // Far deeper than any reader can follow.
    const depth = 100_000;
    await write(
      'deep.docx',
      await buildDocx(
        `${'<w:tbl><w:tr><w:tc>'.repeat(depth)}${paragraph(secret)}${'</w:tc></w:tr></w:tbl>'.repeat(depth)}`,
      ),
    );
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

test.use({ models: ['embedding', 'llm'] });

test('hostile documents are contained, and private words stay in the library', async ({
  app,
  window,
  files,
  userData,
}) => {
  await choose(app, [files]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  await expect(window.getByRole('button', { name: '1 ready' })).toBeVisible();
  await expect(window.getByRole('button', { name: '2 failed' })).toBeVisible();
  await expect(window.getByText('1 file was not added.')).toBeVisible();

  const ask = async (text: string) => {
    await window.getByRole('textbox', { name: 'Question' }).fill(text);
    await window.keyboard.press('Enter');
  };
  await ask(`What is ${secret}?`);
  const log = window.getByRole('log');
  await expect(log).toContainText(`The code word is ${secret}.`);
  // The text of the document is shown, but never becomes a part of the page.
  await expect(window.getByRole('main').locator('img')).toHaveCount(0);
  await ask(`When it fails, what is ${secret}?`);
  await expect(window.getByRole('alert')).toBeVisible();

  await window.getByRole('button', { name: 'Search', exact: true }).click();
  await window.getByLabel('Search in documents').fill(secret);
  await window.keyboard.press('Enter');
  await expect(window.getByRole('main')).toContainText(`The code word is ${secret}.`);
  await window.evaluate(`documind.request('viewer.page', {
    documentId: 1, versionNumber: 1, page: 1, width: 500 })`);
  await app.close();

  // A second start would write what it finds about unfinished work.
  await (await launch(userData, true)).close();

  const names = await readdir(userData, { recursive: true, withFileTypes: true });
  const outside = names
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !relative(userData, path).startsWith('library'));
  const logs = outside.filter((path) => path.endsWith('.log'));
  const text = (await Promise.all(logs.map((path) => readFile(path, 'utf8')))).join('\n');
  // Proves that the failures were recorded at all.
  expect(text).toContain('"event":"request-failed","method":"generate"');
  expect(text).toContain('"event":"started"');
  for (const path of outside) {
    const content = await readFile(path);
    const found = [secret, Buffer.from(secret, 'utf16le')].some((word) => content.includes(word));
    expect(found, relative(userData, path)).toBe(false);
  }
  expect(text).not.toMatch(/[A-Z]:\\\\|\/(home|tmp|Users)\//);
});
