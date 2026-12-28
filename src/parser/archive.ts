import { createReadStream } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { PassThrough } from 'node:stream';
import { createInflateRaw } from 'node:zlib';
import { AppError } from '../shared/errors';

const endMark = 0x06054b50;
const entryMark = 0x02014b50;
const contentMark = 0x04034b50;
const maximumUnpackedSize = 1024 ** 3;
const tagStart = '<'.charCodeAt(0);

interface Entry {
  name: string;
  method: number;
  packedSize: number;
  size: number;
  position: number;
}

/**
 * Checks a DOCX or XLSX file before its reader unpacks it to memory. A small file can otherwise
 * become more data than the computer can hold. The sizes in the table of contents can be wrong, so
 * every entry is unpacked once without keeping it.
 *
 * The readers make objects from the tags in the file, which need far more memory than the text: a
 * Word file of 150 KB can need several gigabytes. So `maximumTags` limits their number.
 *
 * Returns the names inside the file.
 */
export async function checkArchive(path: string, maximumTags: number): Promise<string[]> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    // The end record is followed only by a comment of at most 65,535 bytes.
    const tail = Buffer.alloc(Math.min(size, 65_557));
    await file.read(tail, 0, tail.length, size - tail.length);
    let end = tail.length - 22;
    while (end >= 0 && tail.readUInt32LE(end) !== endMark) end -= 1;
    if (end < 0) throw new AppError('FILE_DAMAGED');

    const directorySize = tail.readUInt32LE(end + 12);
    const start = tail.readUInt32LE(end + 16);
    if (start + directorySize > size) throw new AppError('FILE_DAMAGED');
    const directory = Buffer.alloc(directorySize);
    await file.read(directory, 0, directory.length, start);

    const names: string[] = [];
    const entries: Entry[] = [];
    let unpackedSize = 0;
    for (let offset = 0; offset + 46 <= directory.length;) {
      if (directory.readUInt32LE(offset) !== entryMark) throw new AppError('FILE_DAMAGED');
      const nameLength = directory.readUInt16LE(offset + 28);
      const entry = {
        name: directory.toString('utf8', offset + 46, offset + 46 + nameLength),
        method: directory.readUInt16LE(offset + 10),
        packedSize: directory.readUInt32LE(offset + 20),
        size: directory.readUInt32LE(offset + 24),
        position: directory.readUInt32LE(offset + 42),
      };
      entries.push(entry);
      unpackedSize += entry.size;
      names.push(entry.name);
      offset +=
        46 + nameLength + directory.readUInt16LE(offset + 30) + directory.readUInt16LE(offset + 32);
    }
    if (unpackedSize > maximumUnpackedSize) throw new AppError('FILE_TOO_LARGE');
    let tags = 0;
    for (const entry of entries) {
      tags += await checkEntry(file, path, entry, maximumTags - tags);
    }
    return names;
  } finally {
    await file.close();
  }
}

/** Fails if the content is larger than the table of contents says. Returns the number of its tags. */
async function checkEntry(
  file: FileHandle,
  path: string,
  { name, method, packedSize, size, position }: Entry,
  maximumTags: number,
): Promise<number> {
  const damaged = (cause?: unknown) => new AppError('FILE_DAMAGED', { cause });
  if (packedSize === 0 && size === 0) return 0;
  const isPacked = method === 8;
  // Otherwise, the content has to be there as it is.
  if (!isPacked && (method !== 0 || packedSize !== size)) throw damaged();
  const hasTags = /\.(xml|rels|vml)$/i.test(name);
  if (!isPacked && !hasTags) return 0;
  const { buffer: header } = await file.read(Buffer.alloc(30), 0, 30, position);
  if (header.readUInt32LE(0) !== contentMark) throw damaged();
  const start = position + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  let tags = 0;
  try {
    await pipeline(
      createReadStream(path, { start, end: start + packedSize - 1 }),
      isPacked ? createInflateRaw() : new PassThrough(),
      async (unpacked: AsyncIterable<Buffer>) => {
        let total = 0;
        for await (const part of unpacked) {
          total += part.length;
          if (total > size) throw damaged();
          if (!hasTags) continue;
          for (const byte of part) if (byte === tagStart) tags += 1;
          if (tags > maximumTags) throw new AppError('FILE_TOO_LARGE');
        }
      },
    );
  } catch (error) {
    throw error instanceof AppError ? error : damaged(error);
  }
  return tags;
}
