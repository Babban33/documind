import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { type Canvas, createCanvas, type Image } from '@napi-rs/canvas';
import type { LanguageFile, RecognisedText } from '../node-shared/services';
import type { TextBox } from '../shared/domain/location';
import { AppError } from '../shared/errors';
import { cleanText } from './extractor';

/** The parts of the Tesseract engine that this module uses. */
interface TesseractApi {
  Init(path: null, languages: string, engine: number): number;
  SetVariable(name: string, value: string): boolean;
  SetImageFile(orientation: number, angle: number): number;
  FindLines(): number;
  GetGradient(): number;
  Recognize(monitor: null): number;
  GetTSVText(page: number): string;
  End(): void;
}
interface TesseractModule {
  TessBaseAPI: new () => TesseractApi;
  FS: { writeFile(path: string, content: Uint8Array): void };
}

const neuralEngine = 1;
/** Words below this are nearly always marks and dirt, not text. */
const minimumConfidence = 30;
/** Text that is read from the wrong side gives a few words with little confidence. */
const goodConfidence = 65;
const goodWordCount = 3;
/** The engine reads best when letters are about 30 pixels high. */
const smallestSide = 1800;
const largestSide = 4200;
/** Gives a normal page 300 dots per inch, which the engine needs. */
export const pageWidth = 2550;
const smallAngle = 0.005;

let engine: { languages: string; module: TesseractModule; api: TesseractApi } | undefined;

async function openEngine(languages: LanguageFile[]) {
  const names = languages.map(({ code }) => code).join('+');
  if (engine?.languages === names) return engine;
  engine?.api.End();
  engine = undefined;
  // The package exists only in the older module format.
  const load = createRequire(import.meta.url)('tesseract.js-core/tesseract-core-simd-lstm') as (
    options: object,
  ) => Promise<TesseractModule>;
  const silent = () => undefined;
  const module = await load({ print: silent, printErr: silent });
  for (const { code, path } of languages) {
    const content = await readFile(path);
    const data = path.endsWith('.gz') ? gunzipSync(content) : content;
    module.FS.writeFile(`${code}.traineddata`, data);
  }
  const api = new module.TessBaseAPI();
  if (api.Init(null, names, neuralEngine) !== 0) throw new AppError('LANGUAGE_INVALID');
  // Finds columns and blocks by itself.
  api.SetVariable('tessedit_pageseg_mode', '3');
  engine = { languages: names, module, api };
  return engine;
}

interface Word {
  text: string;
  confidence: number;
  /** Block, paragraph and line. */
  place: [number, number, number];
  left: number;
  top: number;
  width: number;
  height: number;
}

function parseWords(table: string): Word[] {
  const words: Word[] = [];
  for (const line of table.split('\n')) {
    const [level, , block, paragraph, row, , left, top, width, height, confidence, ...rest] =
      line.split('\t');
    const text = cleanText(rest.join('\t')).trim();
    if (level !== '5' || text === '' || Number(confidence) < minimumConfidence) continue;
    words.push({
      text,
      confidence: Number(confidence),
      place: [Number(block), Number(paragraph), Number(row)],
      left: Number(left),
      top: Number(top),
      width: Number(width),
      height: Number(height),
    });
  }
  return words;
}

function averageConfidence(words: Word[]): number {
  let total = 0;
  let characters = 0;
  for (const { text, confidence } of words) {
    total += confidence * text.length;
    characters += text.length;
  }
  return characters === 0 ? 0 : total / characters;
}

/** Turns a picture by a number of quarters, clockwise. */
function turn(picture: Canvas, quarters: number): Canvas {
  const isSideways = quarters % 2 === 1;
  const { width, height } = picture;
  const canvas = createCanvas(isSideways ? height : width, isSideways ? width : height);
  const context = canvas.getContext('2d');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((quarters * Math.PI) / 2);
  context.drawImage(picture, -width / 2, -height / 2);
  return canvas;
}

/** Text in pictures is often small. The engine needs larger letters. */
function resize(picture: Canvas | Image): Canvas {
  const longest = Math.max(picture.width, picture.height);
  const scale =
    longest < smallestSide
      ? Math.min(4, smallestSide / longest)
      : Math.min(1, largestSide / longest);
  const canvas = createCanvas(
    Math.max(1, Math.round(picture.width * scale)),
    Math.max(1, Math.round(picture.height * scale)),
  );
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

interface Attempt {
  words: Word[];
  confidence: number;
  quarters: number;
  /** The small angle by which the lines of text were straightened. */
  angle: number;
}

/** Equal pictures give the same text, as long as the languages are the same. */
export function hashPicture(picture: Canvas, languages: LanguageFile[]): string {
  const { width, height } = picture;
  const names = languages.map(({ code }) => code).join('+');
  return createHash('sha256')
    .update(`${names} ${width}x${height}`)
    .update(picture.data())
    .digest('hex');
}

/** Reads the text in a picture, also when it is turned or a little crooked. */
export async function recognise(
  picture: Canvas | Image,
  languages: LanguageFile[],
): Promise<RecognisedText> {
  const { module, api } = await openEngine(languages);
  const upright = resize(picture);

  const read = (quarters: number): Attempt => {
    const canvas = quarters === 0 ? upright : turn(upright, quarters);
    module.FS.writeFile('/input', canvas.toBuffer('image/png'));
    if (api.SetImageFile(1, 0) !== 0) throw new AppError('FILE_DAMAGED');
    api.FindLines();
    let angle = api.GetGradient();
    if (Math.abs(angle) >= smallAngle) api.SetImageFile(1, angle);
    else angle = 0;
    api.Recognize(null);
    const words = parseWords(api.GetTSVText(0));
    return { words, confidence: averageConfidence(words), quarters, angle };
  };
  const isGood = ({ words, confidence }: Attempt) =>
    words.length >= goodWordCount && confidence >= goodConfidence;
  const score = ({ words, confidence }: Attempt) =>
    confidence * words.reduce((total, { text }) => total + text.length, 0);

  let best = read(0);
  for (const quarters of [1, 3, 2]) {
    if (isGood(best)) break;
    const attempt = read(quarters);
    if (score(attempt) > score(best)) best = attempt;
  }
  return assemble(best, upright.width, upright.height);
}

/** Joins the words to lines, and gives each word its place in the original picture. */
function assemble(attempt: Attempt, width: number, height: number): RecognisedText {
  const { words, quarters, angle } = attempt;
  const boxes: TextBox[] = [];
  let text = '';
  let previous: Word | undefined;
  for (const word of words) {
    if (previous) {
      const [block, paragraph, line] = previous.place;
      const isSameParagraph = block === word.place[0] && paragraph === word.place[1];
      if (!isSameParagraph) text += '\n\n';
      else text += line === word.place[2] ? ' ' : '\n';
    }
    previous = word;
    boxes.push({
      start: text.length,
      end: text.length + word.text.length,
      confidence: Math.round(word.confidence),
      ...toOriginal(word, quarters, angle, width, height),
    });
    text += word.text;
  }
  return { text, boxes };
}

/** Undoes the straightening and the turn for one rectangle. */
function toOriginal(word: Word, quarters: number, angle: number, width: number, height: number) {
  const isSideways = quarters % 2 === 1;
  const [turnedWidth, turnedHeight] = isSideways ? [height, width] : [width, height];
  const total = -angle - (quarters * Math.PI) / 2;
  const corners = [
    [word.left, word.top],
    [word.left + word.width, word.top],
    [word.left, word.top + word.height],
    [word.left + word.width, word.top + word.height],
  ].map(([x = 0, y = 0]) => {
    const [fromX, fromY] = [x - turnedWidth / 2, y - turnedHeight / 2];
    return [
      width / 2 + fromX * Math.cos(total) - fromY * Math.sin(total),
      height / 2 + fromX * Math.sin(total) + fromY * Math.cos(total),
    ];
  });
  const xs = corners.map(([x = 0]) => x);
  const ys = corners.map(([, y = 0]) => y);
  const left = Math.max(0, Math.min(...xs));
  const top = Math.max(0, Math.min(...ys));
  return {
    x: left / width,
    y: top / height,
    width: (Math.min(width, Math.max(...xs)) - left) / width,
    height: (Math.min(height, Math.max(...ys)) - top) / height,
  };
}
