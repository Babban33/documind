import type { CellValue, TableColumn } from '../shared/domain/documents';

/** A value together with the text that a person sees. */
export interface GridCell {
  value: CellValue;
  text: string;
  type: TableColumn['type'];
  /** A currency sign or a percent sign. */
  unit?: string;
}

const currency = '[$€£¥₹]';
const grouped = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+`;
const numberPattern = new RegExp(
  `^(-?)\\s*(${currency})?\\s*(-?)(${grouped})(?:[eE]([+-]?\\d{1,3}))?\\s*(${currency}|%)?$`,
);
const isoDate = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?$/;

/** Turns "1.234,5" into "1,234.5". */
const swapSeparators = (text: string) =>
  text.replace(/[.,]/g, (mark) => (mark === '.' ? ',' : '.'));

/** Whether numbers are written like "1.234,50". A value such as "1,234" alone does not say so. */
export function usesDecimalComma(texts: (string | undefined)[]): boolean {
  const isWritten = (pattern: string) => {
    const number = new RegExp(`^\\(?-?\\s*${currency}?\\s*${pattern}\\s*(${currency}|%)?\\)?$`);
    return texts.some((text) => text !== undefined && number.test(text.trim()));
  };
  return (
    isWritten(String.raw`(\d+|\d{1,3}(\.\d{3})+),\d{1,2}`) &&
    !isWritten(String.raw`(\d+|\d{1,3}(,\d{3})+)\.\d{1,2}`)
  );
}

/** Finds the type of a written value. Anything uncertain stays text. */
export function interpret(text: string, decimalComma = false): GridCell | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const asText: GridCell = { value: trimmed, text: trimmed, type: 'text' };

  if (/^(true|false)$/i.test(trimmed)) {
    return { value: trimmed.toLowerCase() === 'true', text: trimmed, type: 'boolean' };
  }
  const date = isoDate.exec(trimmed);
  if (date) {
    const [, year, month, day, hour, minute, second = '00'] = date;
    if (!isRealDate(Number(year), Number(month), Number(day))) return asText;
    const time = hour === undefined ? '' : `T${hour}:${minute}:${second}`;
    return { value: `${year}-${month}-${day}${time}`, text: trimmed, type: 'date' };
  }

  // Accountants write negative amounts in brackets.
  const inner = /^\((.+)\)$/.exec(trimmed)?.[1]?.trim();
  if (inner !== undefined) {
    const amount = interpret(inner, decimalComma);
    const isAmount = amount?.type === 'number' && typeof amount.value === 'number';
    return isAmount && Number(amount.value) > 0
      ? { ...amount, value: -Number(amount.value), text: trimmed }
      : asText;
  }

  const match = numberPattern.exec(decimalComma ? swapSeparators(trimmed) : trimmed);
  if (!match) return asText;
  const [, sign, before, innerSign, digits = '', exponent, after] = match;
  const plain = digits.replaceAll(',', '');
  // Codes such as 00123 and long card or account numbers would lose digits as numbers.
  if (/^0\d/.test(plain) || plain.replace('.', '').length > 15) return asText;
  const value = Number(`${plain}${exponent ? `e${exponent}` : ''}`);
  const unit = before ?? after;
  return {
    value: sign || innerSign ? -value : value,
    text: trimmed,
    type: 'number',
    ...(unit ? { unit } : {}),
  };
}

export function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const slashDate = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/;

/**
 * Reads dates such as 13/05/2025. The order of day and month is accepted only if at least one
 * date in the column makes it certain.
 */
export function interpretSlashDates(cells: (GridCell | undefined)[]): (GridCell | undefined)[] {
  const parts = cells.map((cell) => (cell?.type === 'text' ? slashDate.exec(cell.text) : null));
  const found = parts.filter((part) => part !== null);
  if (found.length === 0) return cells;
  const dayFirst = found.some(([, first]) => Number(first) > 12);
  const monthFirst = found.some(([, , second]) => Number(second) > 12);
  if (dayFirst === monthFirst) return cells;

  const pad = (value: number) => String(value).padStart(2, '0');
  return cells.map((cell, index) => {
    const part = parts[index];
    if (!cell || !part) return cell;
    const [, first, second, year] = part.map(Number);
    if (first === undefined || second === undefined || year === undefined) return cell;
    const [day, month] = dayFirst ? [first, second] : [second, first];
    if (!isRealDate(year, month, day)) return cell;
    return { value: `${year}-${pad(month)}-${pad(day)}`, text: cell.text, type: 'date' };
  });
}
