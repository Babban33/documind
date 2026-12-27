import { open } from 'node:fs/promises';
import { AppError } from '../shared/errors';

const endMark = 0x06054b50;
const entryMark = 0x02014b50;
const maximumUnpackedSize = 1024 ** 3;

/**
 * Checks the table of contents of a DOCX or XLSX file before anything is unpacked. A small file
 * can otherwise unpack to more data than the computer can hold. Returns the names inside it.
 */
export async function checkArchive(path: string): Promise<string[]> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    // The end record is followed only by a comment of at most 65,535 bytes.
    const tail = Buffer.alloc(Math.min(size, 65_557));
    await file.read(tail, 0, tail.length, size - tail.length);
    let end = tail.length - 22;
    while (end >= 0 && tail.readUInt32LE(end) !== endMark) end -= 1;
    if (end < 0) throw new AppError('FILE_DAMAGED');

    const directory = Buffer.alloc(tail.readUInt32LE(end + 12));
    const start = tail.readUInt32LE(end + 16);
    if (start + directory.length > size) throw new AppError('FILE_DAMAGED');
    await file.read(directory, 0, directory.length, start);

    const names: string[] = [];
    let unpackedSize = 0;
    for (let offset = 0; offset + 46 <= directory.length;) {
      if (directory.readUInt32LE(offset) !== entryMark) throw new AppError('FILE_DAMAGED');
      unpackedSize += directory.readUInt32LE(offset + 24);
      const nameLength = directory.readUInt16LE(offset + 28);
      names.push(directory.toString('utf8', offset + 46, offset + 46 + nameLength));
      offset +=
        46 + nameLength + directory.readUInt16LE(offset + 30) + directory.readUInt16LE(offset + 32);
    }
    if (unpackedSize > maximumUnpackedSize) throw new AppError('FILE_TOO_LARGE');
    return names;
  } finally {
    await file.close();
  }
}
