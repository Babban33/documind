import {
  citationMark,
  markPattern,
  statementMark,
  type StatementMark,
} from '../../shared/domain/answer';
import { describeLocation } from '../../shared/domain/source';
import { findPassage } from '../../shared/domain/viewer';
import type { Evidence } from './evidence';
import { noAnswerMark } from './prompts';

export interface CheckedAnswer {
  /** Markdown with the marks of `shared/domain/answer`. */
  text: string;
  /** The passages that the text refers to. The first one has the number 1. */
  cited: Evidence[];
}

/** One or more tags in a row, such as `[S1]`, `[S1, S3]` or `[S1] [S3]`. */
const tag = String.raw`\[\s*S\s*\d+(?:\s*[,;]\s*S?\s*\d+)*\s*\]`;
const tags = new RegExp(String.raw`(?:[ \t]*${tag})+`, 'gi');
/** A line that only names sources, such as "- **Sources:** [S1] [S3]". */
const sourceLine = new RegExp(
  String.raw`^[\s*+-]*(?:\d+[.)]\s+)?[\s*]*(?:sources?[\s*]*:?)?[\s*]*((?:${tag}[\s,;]*)+)[\s*.:]*$`,
  'i',
);
/** The start of a tag such as `[Source 3]` or `[Source S3]`. */
const longTag = /\[\s*sources?\s+S?(?=\d)/gi;
/** A tag that starts a line, such as in "- **S1**: The rent is monthly". */
const labelTag = /^([ \t]*(?:[-*+][ \t]+|\d+[.)][ \t]+)?)\**S(\d+)\**[ \t]*:\**/gim;
/** Tags in front of the statement that they support. */
const leadingTags = new RegExp(
  String.raw`^([ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?)((?:${tag}[ \t]*)+)(?=\S)(?!.*${tag})(.+)$`,
  'gim',
);
/** A tag as a word, such as in "Sources S1 and S2 differ". */
const namedTag = /(?<=\bsources?\**:?\**\s(?:\[?S\d+\]?(?:,|\sand|,\sand)?\s)*)S(\d+)\b/gi;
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

  /** The marks to add to a statement, for what the model did not support or left out. */
  const marksFor = (sentence: string, sources: Evidence[]): string => {
    const problem = findProblem(sentence, sources, evidence);
    if (!problem) return '';
    const found = sources.length === 0 ? findSources(sentence, evidence) : [];
    const rest = found.length > 0 ? findProblem(sentence, found, evidence) : problem;
    const marks = found.map((passage) => citationMark(numberOf(passage)));
    return [...(rest ? [statementMark(rest)] : []), ...marks].map((mark) => ` ${mark}`).join('');
  };

  /** Checks a text that has the same sources from its start to its end. */
  const check = (text: string, sources: Evidence[], fromBefore: Evidence[]) =>
    isComplete
      ? text
          .split(new RegExp(`(${sentenceEnd.source})`, sentenceEnd.flags))
          .map((sentence, index) => {
            const own = index === 0 ? [...fromBefore, ...sources] : sources;
            const added = marksFor(sentence, own);
            return added ? sentence.replace(/\s*$/, (space) => `${added}${space}`) : sentence;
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
    /** Sources in the middle of a sentence, which also support the rest of it. */
    let open: Evidence[] = [];
    const statement = (end: number, sources: Evidence[]) => {
      const text = line.slice(position, end);
      converted += isLabel || isTable ? text : check(text, sources, open);
      position = end;
    };
    for (const match of line.matchAll(tags)) {
      const passages = passagesOf(match[0]);
      const endsSentence = /[.!?]\s*$/.test(line.slice(position, match.index));
      statement(match.index, passages);
      open = endsSentence ? [] : passages;
      const marks = passages.map((passage) => citationMark(numberOf(passage))).join(' ');
      converted += /\S$/.test(converted) && marks ? ` ${marks}` : marks;
      position = match.index + match[0].length;
    }
    statement(line.length, []);
    if (!isTable || isLabel || !isComplete) return converted;
    // The cells of a row belong together, so a source in one of them supports all of them.
    const added = marksFor(line.replace(tags, ''), all);
    return added ? converted.replace(/\s*\|?\s*$/, `${added} |`) : converted;
  };

  // Text that already looks like a mark comes from the model or from a document.
  const plain = answer
    .replace(new RegExp(markPattern, 'g'), '')
    // A refusal after an answer says nothing.
    .replace(new RegExp(String.raw`\s*\[?${noAnswerMark}\]?\.?`, 'g'), '');
  const written = (isComplete ? plain : plain.replace(unfinishedTag, ''))
    .replace(/\[([^[\]\n]+)\](?!\()/g, (text, name: string) => tagsOf(name, evidence) || text)
    .replace(longTag, '[S')
    .replace(labelTag, '$1[S$2]')
    .replace(namedTag, '[S$1]')
    .replace(leadingTags, (line, start: string, found: string, statement: string) =>
      isComplete ? `${start}${statement.trimEnd()} ${found.trim()}` : line,
    )
    .split('\n');
  const lines = joinSourceLines(written);
  const converted = lines.map((line, index) =>
    convertLine(line, /^\s*\|[\s|:-]+$/.test(lines[index + 1] ?? '')),
  );
  return { text: converted.join('\n').trim(), cited };
}

/**
 * Moves tags that have a line of their own to the statement that they support. That is the list
 * below them, or else the statement above them, or else the one below.
 */
function joinSourceLines(lines: string[]): string[] {
  const result: string[] = [];
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const isStatement = (line = '') =>
    line.trim() !== '' && !/^\s*#/.test(line) && !/^\s*\*\*[^*]+\*\*:?\s*$/.test(line);
  const add = (line: string, found: string) =>
    new RegExp(tag, 'i').test(line) ? line : `${line.trimEnd()} ${found}`;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    const found = sourceLine
      .exec(line)?.[1]
      ?.replace(/\][\s,;]+/g, '] ')
      .trim();
    if (!found) {
      result.push(line);
      continue;
    }
    const indent = indentOf(line);
    const isBelow = (next = '') =>
      next.trim() !== '' && indentOf(next) > indent && !sourceLine.test(next);
    if (isBelow(lines[index + 1])) {
      const shift = indentOf(lines[index + 1] ?? '') - indent;
      while (isBelow(lines[index + 1])) {
        index++;
        const below = lines[index] ?? '';
        result.push(add(below.slice(Math.min(shift, indentOf(below))), found));
      }
      continue;
    }
    const last = result.findLastIndex((earlier) => earlier.trim() !== '');
    const next = lines.findIndex((later, at) => at > index && later.trim() !== '');
    const nextLine = lines[next] ?? '';
    if (isStatement(result[last])) {
      result.length = last + 1;
      result[last] = `${(result[last] ?? '').trimEnd()} ${found}`;
    } else if (isStatement(nextLine) && !sourceLine.test(nextLine)) {
      result.push(add(nextLine, found));
      index = next;
    } else {
      result.push(line);
    }
  }
  return result;
}

/** The tags for the name or path of a document, which some models write instead of a tag. */
function tagsOf(name: string, evidence: Evidence[]): string {
  const wanted = simplify(name).trim();
  return evidence
    .filter(({ documentName, folderPath }) =>
      [documentName, `${folderPath}/${documentName}`].some((path) => simplify(path) === wanted),
    )
    .map(({ tag }) => `[S${tag}]`)
    .join(' ');
}

function findProblem(
  sentence: string,
  sources: Evidence[],
  evidence: Evidence[],
): StatementMark | undefined {
  const text = sentence.replace(/[*_`]/g, '').trim();
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return undefined;
  const supported = isSupported(text, sources.length > 0 ? sources : evidence, evidence);
  if (!supported) return 'unconfirmed';
  // A short label or an introduction such as "The differences are:" states nothing.
  const isLabel =
    text.endsWith(':') ||
    (words.length < 4 && !/\d/.test(text)) ||
    /^\*\*[^*]+\*\*$/.test(sentence.trim());
  return sources.length === 0 && !isLabel ? 'interpretation' : undefined;
}

/**
 * Finds the sources of a statement for which the model gave none. This needs numbers that identify
 * a passage, because each of them is in no other one.
 */
function findSources(statement: string, evidence: Evidence[]): Evidence[] {
  const telling = numbersIn(simplify(statement)).filter(
    (number) => /\d{3}|\./.test(number) && !isYear(number),
  );
  const found = telling.map((number) =>
    evidence.filter(({ text }) => numbersIn(simplify(text)).includes(number)),
  );
  if (found.some((passages) => passages.length !== 1)) return [];
  return [...new Set(found.flat())];
}

/** Models like to add a currency to a plain number, which changes what it says. */
const currencies = [
  /€|(?<!\p{L})eur(?:os?)?(?!\p{L})/u,
  /\$|(?<!\p{L})(?:usd|dollars?)(?!\p{L})/u,
  /£|(?<!\p{L})(?:gbp|pounds?)(?!\p{L})/u,
  /¥|(?<!\p{L})(?:jpy|yen|cny|yuan)(?!\p{L})/u,
  /₹|(?<!\p{L})(?:inr|rs|rupees?)(?!\p{L})/u,
];

const isYear = (number: string) => /^(?:19|20)\d\d$/.test(number);

/** Whether every number, currency and quotation of a statement is in one of its passages. */
function isSupported(statement: string, passages: Evidence[], evidence: Evidence[]): boolean {
  const texts = passages.map(toText);
  const known = new Set(texts.flatMap(numbersIn));
  // A year often follows from another source, for example "more than in 2022".
  for (const number of evidence.map(toText).flatMap(numbersIn)) {
    if (isYear(number)) known.add(number);
  }
  if (!numbersIn(simplify(statement)).every((number) => known.has(number))) return false;

  const said = simplify(statement);
  const isAdded = (currency: RegExp) =>
    currency.test(said) && !texts.some((text) => currency.test(text));
  if (currencies.some(isAdded)) return false;

  const quotations = [...statement.matchAll(/["“„«]([^"“”„«»]+)["”“»]/g)]
    .map(([, quotation = '']) => simplify(quotation).replace(/^[\s….]+|[\s….,;:!?]+$/g, ''))
    .filter((quotation) => /\s/.test(quotation));
  return quotations.every((quotation) =>
    texts.some((text) => findPassage(text, quotation) !== undefined),
  );
}

/** What a passage says, with the information in its name and place. */
const toText = ({ text, documentName, folderPath, location }: Evidence) =>
  simplify([text, documentName, folderPath, describeLocation(location)].join('\n'));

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
