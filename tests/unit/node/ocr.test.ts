import { createCanvas } from '@napi-rs/canvas';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Languages } from '../../../src/core/library/languages';
import { openPicture } from '../../../src/parser/picture';
import { pageWidth, recognise } from '../../../src/parser/ocr';
import { temporaryFolder } from './temporary-folder';
import { writeFile } from 'node:fs/promises';
import { drawFile, openOnce } from '../../../src/parser/open-file';
import { extractPdf } from '../../../src/parser/pdf';
import { extractWith } from './extract';
import { buildPdf } from './pdf-builder';

vi.setConfig({ testTimeout: 30_000 });

const lines = [
  'Invoice number 48213',
  'The total amount is $1,250.00',
  'Payment is due on 14 March',
];
const side = 900;

interface Options {
  size?: number;
  /** In degrees. */
  turn?: number;
  color?: string;
  /** Number of dark dots. */
  dirt?: number;
}

function draw({ size = 28, turn = 0, color = 'black', dirt = 0 }: Options = {}) {
  const canvas = createCanvas(side, side);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, side, side);
  context.save();
  context.translate(side / 2, side / 2);
  context.rotate((turn * Math.PI) / 180);
  context.fillStyle = color;
  context.font = `${size}px sans-serif`;
  for (const [index, line] of lines.entries()) context.fillText(line, -300, index * size * 1.8);
  context.restore();
  context.fillStyle = 'rgba(0, 0, 0, 0.4)';
  // A fixed pattern, so that every run is the same.
  for (let i = 1; i <= dirt; i++) context.fillRect((i * 7919) % side, (i * 104_729) % side, 2, 2);
  return canvas;
}

const files = () => new Languages(join(temporaryFolder(), 'languages')).files(['eng']);
const read = async (options?: Options) => recognise(draw(options), await files());
const flat = (text: string) => text.replace(/\s+/g, ' ');

test.for([
  ['clear', {}],
  ['small', { size: 12 }],
  ['on its side', { turn: 90 }],
  ['upside down', { turn: 180 }],
  ['on its other side', { turn: 270 }],
  ['a little crooked', { turn: -4 }],
] as [string, Options][])('reads text that is %s', async ([, options]) => {
  const { text, boxes } = await read(options);
  expect(flat(text)).toBe(lines.join(' '));
  expect(boxes.map(({ start, end }) => text.slice(start, end))).toEqual(flat(text).split(' '));
  expect(Math.min(...boxes.map(({ confidence }) => confidence ?? 0))).toBeGreaterThan(60);
});

test('gives each word its place in the original picture', async () => {
  for (const turn of [0, 90, 180, 270, 5]) {
    const { boxes } = await read({ turn });
    const [first] = boxes;
    // The first word starts 300 pixels left of the middle, before the turn.
    const angle = (turn * Math.PI) / 180;
    const [x, y] = [0.5 - (Math.cos(angle) * 300) / side, 0.5 - (Math.sin(angle) * 300) / side];
    const margin = 0.02;
    expect(first?.x).toBeLessThan(x + margin);
    expect((first?.x ?? 0) + (first?.width ?? 0)).toBeGreaterThan(x - margin);
    expect(first?.y).toBeLessThan(y + margin);
    expect((first?.y ?? 0) + (first?.height ?? 0)).toBeGreaterThan(y - margin);
  }
});

test('reads a bad copy, and is less sure about it', async () => {
  const clear = await read();
  const bad = await read({ size: 20, color: '#777', dirt: 5000 });
  const average = ({ boxes }: Awaited<ReturnType<typeof read>>) =>
    boxes.reduce((total, { confidence = 0 }) => total + confidence, 0) / boxes.length;
  expect(flat(bad.text)).toContain('total amount');
  expect(average(bad)).toBeLessThan(average(clear));
});

test('finds no text in an empty picture', async () => {
  const empty = createCanvas(200, 200);
  expect(await recognise(empty, await files())).toEqual({ text: '', boxes: [] });
});

test('turns a photo the way the camera recorded', async () => {
  // Orientation 6 means that the camera was held on its side.
  const content = createCanvas(40, 20).toBuffer('image/jpeg');
  const exif = Buffer.from(
    'ffe1002245786966000049492a00080000000100120103000100000006000000',
    'hex',
  );
  const turned = Buffer.concat([
    content.subarray(0, 2),
    exif,
    Buffer.alloc(4),
    content.subarray(2),
  ]);
  const path = join(temporaryFolder(), 'photo.jpg');
  await writeFile(path, turned);
  expect(await openPicture(path)).toMatchObject({ width: 20, height: 40 });
});

/** A picture of a page with one line of text, at a height given as a part of the page. */
async function scanPage(text: string, height: number) {
  const canvas = createCanvas(1200, 1600);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 1600);
  context.fillStyle = 'black';
  context.font = '44px sans-serif';
  context.fillText(text, 120, 1600 * height);
  return { content: await canvas.encode('jpeg', 80), width: 1200, height: 1600 };
}

test('reads only the scanned pages of a mixed PDF file, at the right place', async () => {
  const digital = { texts: [{ x: 50, y: 700, text: 'This page has digital text already' }] };
  const content = buildPdf([
    digital,
    { scan: await scanPage('The scanned contract ends in June', 0.25) },
    digital,
    // Scanners often store a page on its side and only note how to turn it.
    { scan: await scanPage('Signed by both parties', 0.5), rotate: 90 },
    { texts: [{ x: 50, y: 700, text: '5' }] },
  ]);
  const { result } = await extractWith(extractPdf, content);
  expect(result.pagesToRecognise).toEqual([2, 4]);

  const path = join(temporaryFolder(), 'mixed.pdf');
  await writeFile(path, content);
  const readPage = async (page: number) =>
    recognise(await drawFile(await openOnce(path, 'pdf'), page, pageWidth), await files());
  const upright = await readPage(2);
  expect(upright.text).toBe('The scanned contract ends in June');
  const [first] = upright.boxes;
  expect(first?.x).toBeCloseTo(0.1, 1);
  expect((first?.y ?? 0) + (first?.height ?? 0)).toBeCloseTo(0.25, 1);

  const turned = await readPage(4);
  expect(turned.text).toBe('Signed by both parties');
  // On the page as the reader sees it, the line runs down the middle.
  expect(turned.boxes[0]?.x).toBeCloseTo(0.5, 1);
  expect(turned.boxes[0]?.y).toBeCloseTo(0.1, 1);
});
