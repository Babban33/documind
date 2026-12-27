import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { Languages } from '../../../src/core/library/languages';
import { temporaryFolder } from './temporary-folder';

/** The start of a language file: the number of parts, and where each one is. */
function languageFile(networkPosition = 300n): Buffer {
  const content = Buffer.alloc(1000);
  content.writeUInt32LE(24, 0);
  content.writeBigInt64LE(networkPosition, 4 + 17 * 8);
  return content;
}

function setUp() {
  const folder = temporaryFolder();
  const languages = new Languages(join(folder, 'languages'));
  const save = async (name: string, content: Buffer) => {
    await writeFile(join(folder, name), content);
    return join(folder, name);
  };
  return { languages, save };
}

test('English is always there', async () => {
  const { languages } = setUp();
  expect(await languages.list()).toEqual([{ code: 'eng', name: 'English', builtIn: true }]);
  const [file] = await languages.files(['deu']);
  expect(file?.code).toBe('eng');
  expect((await stat(file?.path ?? '')).size).toBeGreaterThan(1_000_000);
  await expect(languages.remove('eng')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
});

test('adds and removes language files', async () => {
  const { languages, save } = setUp();
  await languages.add(await save('deu.traineddata', languageFile()));
  await languages.add(await save('chi_sim.traineddata.gz', gzipSync(languageFile())));
  expect((await languages.list()).map(({ name }) => name)).toEqual([
    'English',
    'Chinese (simplified)',
    'German',
  ]);
  const files = await languages.files(['eng', 'chi_sim']);
  expect(files.map(({ code }) => code)).toEqual(['eng', 'chi_sim']);
  expect(await readFile(files[1]?.path ?? '')).toEqual(languageFile());

  await languages.remove('deu');
  expect(await languages.list()).toHaveLength(2);
});

test('refuses files that are not language files', async () => {
  const { languages, save } = setUp();
  const refuse = async (name: string, content: Buffer) =>
    expect(languages.add(await save(name, content))).rejects.toMatchObject({
      code: 'LANGUAGE_INVALID',
    });
  await refuse('notes.txt', languageFile());
  await refuse('deu.traineddata', Buffer.from('text'));
  await refuse('deu.traineddata', languageFile(-1n));
  await refuse('deu.traineddata.gz', languageFile());
  await expect(languages.remove('../eng')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  expect(await languages.list()).toHaveLength(1);
});
