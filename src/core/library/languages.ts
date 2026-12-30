import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { LanguageFile } from '../../node-shared/services';
import { languageName, type RecognitionLanguage } from '../../shared/domain/languages';
import { AppError } from '../../shared/errors';
import { moveFile } from '../move-file';

const builtInCode = 'eng';
const maximumSize = 300 * 1024 ** 2;
const fileName = /^([a-z]{3}(?:_[a-z]+)*)\.traineddata(\.gz)?$/i;
/** Position of the neural network in the list of parts at the start of a language file. */
const networkPart = 17;

/** Manages the language files of text recognition. They are files, never downloads. */
export class Languages {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  async list(): Promise<RecognitionLanguage[]> {
    const names = await readdir(this.#folder).catch(() => []);
    const added = names
      .map((name) => fileName.exec(name)?.[1])
      .filter((code) => code !== undefined && code !== builtInCode) as string[];
    return [builtInCode, ...added.sort()].map((code) => ({
      code,
      name: languageName(code),
      builtIn: code === builtInCode,
    }));
  }

  /** The files for the given languages, or the built-in one if none of them is installed. */
  async files(codes: string[]): Promise<LanguageFile[]> {
    const installed = await this.list();
    const chosen = installed.filter(({ code }) => codes.includes(code));
    return (chosen.length > 0 ? chosen : installed.slice(0, 1)).map(({ code, builtIn }) => ({
      code,
      path: builtIn ? builtInFile() : join(this.#folder, `${code}.traineddata`),
    }));
  }

  /** Copies a language file that the user chose, after checking that it is one. */
  async add(path: string): Promise<string> {
    const [, name, isCompressed] = fileName.exec(basename(path)) ?? [];
    if (!name) throw new AppError('LANGUAGE_INVALID');
    const code = name.toLowerCase();
    await mkdir(this.#folder, { recursive: true });
    const temporary = join(this.#folder, `${randomUUID()}.part`);
    try {
      if ((await stat(path)).size > maximumSize) throw new AppError('FILE_TOO_LARGE');
      const target = createWriteStream(temporary);
      let size = 0;
      const limit = async function* (source: AsyncIterable<Buffer>) {
        for await (const chunk of source) {
          size += chunk.length;
          // A small compressed file can become extremely large.
          if (size > maximumSize) throw new AppError('FILE_TOO_LARGE');
          yield chunk;
        }
      };
      if (isCompressed) await pipeline(createReadStream(path), createGunzip(), limit, target);
      else await pipeline(createReadStream(path), limit, target);
      if (!(await isLanguageFile(temporary))) throw new AppError('LANGUAGE_INVALID');
      await moveFile(temporary, join(this.#folder, `${code}.traineddata`));
      return code;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(isCompressed ? 'LANGUAGE_INVALID' : 'FILE_UNREADABLE', { cause: error });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async remove(code: string): Promise<void> {
    if (code === builtInCode || !fileName.test(`${code}.traineddata`)) {
      throw new AppError('INVALID_REQUEST');
    }
    await rm(join(this.#folder, `${code}.traineddata`), { force: true });
  }
}

function builtInFile(): string {
  const packageFile = createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json');
  return join(dirname(packageFile), '4.0.0_best_int', 'eng.traineddata.gz');
}

/** The file starts with the number of its parts, followed by the position of each part. */
async function isLanguageFile(path: string): Promise<boolean> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4 + 64 * 8), 0, 4 + 64 * 8, 0);
    if (bytesRead < 4) return false;
    const count = buffer.readUInt32LE(0);
    if (count <= networkPart || count > 64 || bytesRead < 4 + count * 8) return false;
    const position = buffer.readBigInt64LE(4 + networkPart * 8);
    return position > 0n && position < BigInt(size);
  } finally {
    await file.close();
  }
}
