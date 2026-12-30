import { readFile } from 'node:fs/promises';
import { createCanvas, type Image, loadImage } from '@napi-rs/canvas';
import { AppError } from '../shared/errors';

/** A small file can describe an image that would fill the memory. */
export const maximumPicturePixels = 100_000_000;

interface Size {
  width: number;
  height: number;
}

/** Reads the size from the start of a PNG, JPEG or WebP file, without decoding the picture. */
export function readPictureSize(content: Buffer): Size | undefined {
  try {
    if (content.toString('latin1', 12, 16) === 'IHDR') {
      return { width: content.readUInt32BE(16), height: content.readUInt32BE(20) };
    }
    if (content.toString('latin1', 8, 12) === 'WEBP') return readWebpSize(content);
    if (content.readUInt16BE(0) === 0xffd8) return readJpegSize(content);
  } catch (error) {
    // The file ends before its size.
    if (!(error instanceof RangeError)) throw error;
  }
  return undefined;
}

function readWebpSize(content: Buffer): Size | undefined {
  switch (content.toString('latin1', 12, 16)) {
    case 'VP8 ':
      return {
        width: content.readUInt16LE(26) & 0x3fff,
        height: content.readUInt16LE(28) & 0x3fff,
      };
    case 'VP8L': {
      const bits = content.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8X':
      return { width: content.readUIntLE(24, 3) + 1, height: content.readUIntLE(27, 3) + 1 };
    default:
      return undefined;
  }
}

function readJpegSize(content: Buffer): Size | undefined {
  let position = 2;
  for (;;) {
    while (content.readUInt8(position) === 0xff && content.readUInt8(position + 1) === 0xff) {
      position += 1;
    }
    if (content.readUInt8(position) !== 0xff) return undefined;
    const marker = content.readUInt8(position + 1);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      return {
        width: content.readUInt16BE(position + 7),
        height: content.readUInt16BE(position + 5),
      };
    }
    position += 2 + content.readUInt16BE(position + 2);
  }
}

export async function openPicture(path: string): Promise<Image> {
  const content = await readFile(path);
  const size = readPictureSize(content);
  if (!size || size.width === 0 || size.height === 0) throw new AppError('FILE_DAMAGED');
  if (size.width * size.height > maximumPicturePixels) throw new AppError('FILE_TOO_LARGE');
  try {
    return await loadImage(content);
  } catch (error) {
    throw new AppError('FILE_DAMAGED', { cause: error });
  }
}

/** Draws a picture with the given width, but never larger than it is. */
export function drawPicture(picture: Image, width: number) {
  const scale = Math.min(1, width / picture.width);
  const canvas = createCanvas(
    Math.max(1, Math.round(picture.width * scale)),
    Math.max(1, Math.round(picture.height * scale)),
  );
  const context = canvas.getContext('2d');
  // Transparent areas would become black in a JPEG file.
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}
