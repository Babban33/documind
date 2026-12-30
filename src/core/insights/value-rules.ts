import type { ValueKind } from '../../shared/domain/insights';

/** A value exactly as it is in the text. */
export interface TextValue {
  kind: ValueKind;
  label: string | null;
  value: string;
}

const monthLanguages = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'da'];
/** Names of the months, such as "March", "Mar" and "März". */
const monthNames = [
  ...new Set(
    monthLanguages.flatMap((language) =>
      (['long', 'short'] as const).flatMap((month) => {
        const format = new Intl.DateTimeFormat(language, {
          month,
          day: 'numeric',
          timeZone: 'UTC',
        });
        return Array.from({ length: 12 }, (_, index) => {
          const parts = format.formatToParts(Date.UTC(2024, index, 1));
          return (parts.find(({ type }) => type === 'month')?.value ?? '').replace(/\.$/, '');
        });
      }),
    ),
  ),
].filter((name) => /^\p{L}{3,}$/u.test(name));
const month = `(?:${monthNames.sort((a, b) => b.length - a.length).join('|')})\\.?`;
const day = '(?:0?[1-9]|[12]\\d|3[01])';
const monthNumber = '(?:0?[1-9]|1[0-2])';
const year = '(?:19|20)\\d\\d';

const number = String.raw`(?:\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?(?![\d])`;
const symbol = '[€$£¥₹]';
const code = '(?:EUR|USD|GBP|CHF|JPY|CNY|INR|SEK|NOK|DKK|PLN|CZK|CAD|AUD)';
const currencyWord = '(?:euros?|dollars?|pounds?|francs?|yen|rupees?)';
const scale =
  '(?:\\s?(?:million(?:en)?|billion|Millionen|Milliarden?|Mio\\.?|Mrd\\.?|bn|[mk](?!\\p{L})))?';

const start = '(?<![\\p{L}\\p{N}])';
const end = '(?![\\p{L}\\p{N}])';

/** In this order: what an earlier rule found is not read again by a later one. */
const rules: { kind: ValueKind; pattern: RegExp; accepts?: (text: string) => boolean }[] = [
  {
    kind: 'email',
    // Without the limit, a long text without spaces would be read again from each of its letters.
    pattern: /[\p{L}\p{N}][\p{L}\p{N}._%+-]{0,63}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu,
  },
  { kind: 'url', pattern: /(?:https?:\/\/|\bwww\.)[^\s<>"'()[\]{}|]*[\p{L}\p{N}/]/giu },
  {
    kind: 'account',
    pattern: new RegExp(
      `${start}[A-Z]{2}\\d{2}(?: ?[A-Z\\d]{4}){2,7}(?: ?[A-Z\\d]{1,3})?${end}`,
      'gu',
    ),
    accepts: isAccountNumber,
  },
  {
    kind: 'phone',
    pattern: new RegExp(
      `${start}(?:\\+|00)[1-9]\\d{0,2}(?:[ ./-]?\\(?\\d{1,5}\\)?){2,7}${end}|` +
        `(?<=(?:tel|phone|telephone|telefon|mobile|mobil|fax|t[ée]l[ée]phone)\\.?:?\\s{0,2})\\(?0\\d[\\d ()/-]{5,16}\\d`,
      'giu',
    ),
    accepts: (text) => {
      const digits = text.replace(/\D/g, '').length;
      return digits >= 7 && digits <= 15;
    },
  },
  {
    kind: 'date',
    pattern: new RegExp(
      [
        `${start}${year}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])${end}`,
        `${start}${day}\\.\\s?${monthNumber}\\.\\s?(?:${year}|\\d\\d)${end}`,
        `${start}(?:${day}/${monthNumber}|${monthNumber}/${day})/(?:${year}|\\d\\d)${end}`,
        `${start}${day}(?:\\.|st|nd|rd|th)?(?:\\s(?:of|de))?\\s${month},?(?:\\sde)?\\s${year}${end}`,
        `${start}${month}\\s${day}(?:st|nd|rd|th)?,?\\s${year}${end}`,
      ].join('|'),
      'giu',
    ),
  },
  {
    kind: 'amount',
    pattern: new RegExp(
      `(?:${symbol}|${start}${code})\\s?-?${number}${scale}|` +
        `(?<![\\p{L}\\p{N}.,])-?${number}${scale}\\s?(?:${symbol}|(?:${code}|${currencyWord})${end})`,
      'gu',
    ),
  },
  {
    kind: 'reference',
    // Letters and digits with separators, such as "RE-2023-1187".
    pattern: new RegExp(
      `${start}[A-Z]{1,6}\\d{0,3}(?:[-/]?\\d+)(?:[-/][A-Z\\d]+){0,12}(?![\\p{L}\\p{N}]|[-/][A-Z\\d])`,
      'gu',
    ),
    accepts: (text) => /[-/]/.test(text) && text.replace(/\D/g, '').length >= 3 && text.length > 5,
  },
];

/** Calculates the check digits of an international bank account number. */
function isAccountNumber(text: string): boolean {
  const compact = text.replaceAll(' ', '');
  if (compact.length < 15 || compact.length > 34) return false;
  let rest = 0;
  for (const character of compact.slice(4) + compact.slice(0, 4)) {
    for (const digit of String(parseInt(character, 36))) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

const longestValue = 160;
const wordsInLabel = 5;
const line = /^[ \t>*•·–-]*(\p{L}[^:：\n|]{1,48}?)[ \t*_]*[:：][ \t*_]*(\S[^\n]*?)[ \t*_|]*$/gmu;
/** These start a sentence, not the name of a value. */
const sentenceStart =
  /^(?:the|this|these|those|that|there|if|when|in|on|at|for|with|as|and|or|we|you|it|he|she|they|is|are|der|die|das|dies\p{L}*|wenn|im|in|am|für|mit|und|oder|wir|sie|es|le|la|les|el|los|las)\s/iu;

/** Finds lines such as "Invoice number: RE-2023-1187". */
function findFields(text: string): TextValue[] {
  return [...text.matchAll(line)].flatMap(([, name = '', value = '']) => {
    const label = name.replace(/^[*_]+|[*_]+$/g, '').trim();
    const isLabel =
      label.split(/\s+/).length <= wordsInLabel &&
      !/[.!?;,"“”]\s|["“”{}<>=]/.test(label) &&
      !sentenceStart.test(label) &&
      // A capital letter, or a script without them.
      !/^\p{Ll}/u.test(label) &&
      // "Meeting at 10:30" and "https://…" are no fields.
      !(/\d$/.test(label) && /^\d/.test(value)) &&
      !value.startsWith('//');
    const isValue = value.length <= longestValue && /[\p{L}\p{N}]/u.test(value);
    return isLabel && isValue ? [{ kind: 'field' as const, label, value }] : [];
  });
}

/**
 * Finds values that have a form of their own. Rows of tables are left out, except for addresses:
 * their numbers belong to the analysis of tables.
 */
export function findValues(text: string, isTable: boolean): TextValue[] {
  const found: TextValue[] = isTable ? [] : findFields(text);
  const taken: { start: number; end: number }[] = [];
  for (const { kind, pattern, accepts } of rules) {
    if (isTable && kind !== 'email' && kind !== 'url') continue;
    for (const match of text.matchAll(pattern)) {
      const value = match[0].trim();
      const from = match.index;
      const to = from + match[0].length;
      if (taken.some((range) => from < range.end && to > range.start)) continue;
      if (accepts && !accepts(value)) continue;
      taken.push({ start: from, end: to });
      found.push({ kind, label: null, value });
    }
  }
  return found;
}

/** The same for values that only differ in case, spaces or the case of their label. */
export const keyOf = ({ label, value }: Pick<TextValue, 'label' | 'value'>) =>
  [label ?? '', value]
    .map((text) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim())
    .join('\n');
