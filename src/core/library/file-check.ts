import { open, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { type DocumentType, typesByExtension } from '../../shared/domain/documents';
import { AppError } from '../../shared/errors';

const megabyte = 1024 ** 2;

/** Large files of these types must fit in memory while they are read. */
const sizeLimits: Record<DocumentType, number> = {
  pdf: 500 * megabyte,
  docx: 100 * megabyte,
  xlsx: 100 * megabyte,
  xls: 100 * megabyte,
  csv: 100 * megabyte,
  txt: 50 * megabyte,
  markdown: 50 * megabyte,
  image: 50 * megabyte,
};

const compoundFile = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const zipFile = Buffer.from('PK\x03\x04', 'latin1');
const png = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
const jpeg = Buffer.from([0xff, 0xd8, 0xff]);
const wideTextMarks = [Buffer.from([0xff, 0xfe]), Buffer.from([0xfe, 0xff])];

const startsWith = (content: Buffer, mark: Buffer) => content.subarray(0, mark.length).equals(mark);

const isText = (content: Buffer) =>
  !content.includes(0) || wideTextMarks.some((mark) => startsWith(content, mark));

const matches: Record<DocumentType, (content: Buffer) => boolean> = {
  // The PDF standard allows other content before the mark.
  pdf: (content) => content.subarray(0, 1024).includes('%PDF-'),
  docx: (content) => startsWith(content, zipFile),
  xlsx: (content) => startsWith(content, zipFile),
  xls: (content) => startsWith(content, compoundFile),
  csv: isText,
  txt: isText,
  markdown: isText,
  image: (content) =>
    startsWith(content, png) ||
    startsWith(content, jpeg) ||
    (content.toString('latin1', 0, 4) === 'RIFF' && content.toString('latin1', 8, 12) === 'WEBP'),
};

export function typeFromName(name: string): DocumentType | undefined {
  return typesByExtension[extname(name).slice(1).toLowerCase()];
}

/** Converts file system failures to messages that the user can act on. */
export function toFileError(error: unknown): unknown {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOSPC') return new AppError('DISK_FULL', { cause: error });
  const unreadable = ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EBUSY', 'EIO', 'EISDIR', 'ELOOP'];
  if (code && unreadable.includes(code)) return new AppError('FILE_UNREADABLE', { cause: error });
  return error;
}

/** Checks the size and the first bytes, because a file name can be wrong. */
export async function checkFile(path: string, type: DocumentType): Promise<void> {
  const { size } = await stat(path);
  if (size === 0) throw new AppError('FILE_EMPTY');
  if (size > sizeLimits[type]) throw new AppError('FILE_TOO_LARGE');

  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
    const content = buffer.subarray(0, bytesRead);
    if (matches[type](content)) return;
    // Office stores a document with a password inside the older file format.
    const isEncrypted = (type === 'docx' || type === 'xlsx') && startsWith(content, compoundFile);
    throw new AppError(isEncrypted ? 'FILE_ENCRYPTED' : 'CONTENT_MISMATCH');
  } finally {
    await file.close();
  }
}
