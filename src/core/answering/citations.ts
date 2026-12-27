import {
  citationMark,
  markPattern,
  statementMark,
  type StatementMark,
} from '../../shared/domain/answer';
import { describeLocation } from '../../shared/domain/source';
import { findPassage } from '../../shared/domain/viewer';
import type { Evidence } from './evidence';

export interface CheckedAnswer {
  /** Markdown with the marks of `shared/domain/answer`. */
  text: string;
  /** The passages that the text refers to. The first one has the number 1. */
  cited: Evidence[];
}

/** One or more tags in a row, such as `[S1]`, `[S1, S3]` or `[S1] [S3]`. */
const tags = /(?:[ \t]*\[\s*S\s*\d+(?:\s*[,;]\s*S?\s*\d+)*\s*\])+/gi;
/** The start of a tag at the end of a text that is still being written. */
const unfinishedTag = /[ \t]*\[[^\]\n]{0,40}$/;
const sentenceEnd = /(?<=[.!?])\s+(?=[\p{Lu}\d"“(*])/u;

/**
 * Replaces the tags that the model wrote by numbered marks. Tags without a passage are removed, so
 * no citation can point to a source that was not found. Then compares the numbers and quotations of
 * each statement with its sources, and marks what they do not support.
 */
export function checkAnswer(
  answer: string,
  evidence: Evidence[],
  { isComplete = true } = {},
): CheckedAnswer {
  const cited: Evidence[] = [];
  const numberOf = (passage: Evidence) => {
    if (!cited.includes(passage)) cited.push(passage);
    return cited.indexOf(passage) + 1;
  };
  const passagesOf = (group: string) => {
    const found = [...group.matchAll(/\d+/g)].map(([tag]) =>
      evidence.find((passage) => passage.tag === Number(tag)),
    );
    return [...new Set(found.filter((passage) => passage !== undefined))];
  };

  /** Checks a text that has the same sources from its start to its end. */
  const check = (text: string, sources: Evidence[]) =>
    isComplete
      ? text
          .split(new RegExp(`(${sentenceEnd.source})`, sentenceEnd.flags))
          .map((sentence) => {
            const mark = findProblem(sentence, sources, evidence);
            return mark
              ? sentence.replace(/\s*$/, (space) => ` ${statementMark(mark)}${space}`)
              : sentence;
          })
          .join('')
      : text;

  const convertLine = (line: string, isTableHead: boolean): string => {
    const isTable = /^\s*\|/.test(line);
    const isLabel = /^\s*#/.test(line) || isTableHead || /^[\s|:-]*$/.test(line);
    const all = passagesOf([...line.matchAll(tags)].join(' '));
    const prefix = /^\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*)*/.exec(line)?.[0] ?? '';
    let converted = prefix;
    let position = prefix.length;
    const statement = (end: number, sources: Evidence[]) => {
      const text = line.slice(position, end);
      converted += isLabel || isTable ? text : check(text, sources);
      position = end;
    };
    for (const match of line.matchAll(tags)) {
      const passages = passagesOf(match[0]);
      statement(match.index, passages);
      converted += passages.map((passage) => ` ${citationMark(numberOf(passage))}`).join('');
      position = match.index + match[0].length;
    }
    statement(line.length, []);
    if (!isTable || isLabel || !isComplete) return converted;
    // The cells of a row belong together, so a source in one of them supports all of them.
    const problem = findProblem(line.replace(tags, ''), all, evidence);
    return problem ? converted.replace(/\s*\|?\s*$/, ` ${statementMark(problem)} |`) : converted;
  };

  // Text that already looks like a mark comes from the model or from a document.
  const plain = answer.replace(new RegExp(markPattern, 'g'), '');
  const lines = (isComplete ? plain : plain.replace(unfinishedTag, '')).split('\n');
  const converted = lines.map((line, index) =>
    convertLine(line, /^\s*\|[\s|:-]+$/.test(lines[index + 1] ?? '')),
  );
  return { text: converted.join('\n').trim(), cited };
}

function findProblem(
  sentence: string,
  sources: Evidence[],
  evidence: Evidence[],
): StatementMark | undefined {
  const text = sentence.replace(/[*_`]/g, '').trim();
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return undefined;
  const supported = isSupported(text, sources.length > 0 ? sources : evidence);
  if (!supported) return 'unconfirmed';
  // A short label or an introduction such as "The differences are:" states nothing.
  const isLabel = text.endsWith(':') || (words.length < 4 && !/\d/.test(text));
  return sources.length === 0 && !isLabel ? 'interpretation' : undefined;
}

/** Whether every number and quotation of a statement is in one of the passages. */
function isSupported(statement: string, passages: Evidence[]): boolean {
  const texts = passages.map(({ text, documentName, folderPath, location }) =>
    simplify([text, documentName, folderPath, describeLocation(location)].join('\n')),
  );
  const known = new Set(texts.flatMap(numbersIn));
  if (!numbersIn(simplify(statement)).every((number) => known.has(number))) return false;

  const quotations = [...statement.matchAll(/["“„«]([^"“”„«»]+)["”“»]/g)]
    .map(([, quotation = '']) => simplify(quotation).replace(/^[\s….]+|[\s….,;:!?]+$/g, ''))
    .filter((quotation) => /\s/.test(quotation));
  return quotations.every((quotation) =>
    texts.some((text) => findPassage(text, quotation) !== undefined),
  );
}

const simplify = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”„«»]/g, '"');

const numberWords =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );

/** Finds the values of all numbers in a text, whatever separators they are written with. */
function numbersIn(text: string): string[] {
  const written = [...text.matchAll(/\p{L}+/gu)]
    .map(([word]) => numberWords.indexOf(word))
    .filter((value) => value !== -1)
    .map(String);
  const digits = [...text.matchAll(/\d+(?:[.,' ]\d+)*/g)].flatMap(([number]) => {
    // Spaces only divide groups of three digits. Otherwise, these are several numbers.
    const isGrouped = /^\d{1,3}(?:[.,' ]\d{3})+(?:[.,]\d+)?$/.test(number);
    return (isGrouped ? [number] : number.split(/[ ']/)).map(valueOf);
  });
  return [...digits, ...written];
}

/** Three digits after the only kind of separator are read as thousands: 1.250 and 1,250 are equal. */
function valueOf(number: string): string {
  const [, whole = number, fraction = ''] = /^(.*)[.,](\d+)$/.exec(number) ?? [];
  const separators = new Set(number.match(/[.,]/g));
  const isWhole = fraction.length === 3 && separators.size === 1 && !/^0+$/.test(whole);
  const digits = (isWhole ? number : whole).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const decimals = isWhole ? '' : fraction.replace(/0+$/, '');
  return decimals ? `${digits}.${decimals}` : digits;
}
