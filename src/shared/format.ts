import type { CellValue, TableColumn } from './domain/documents';
import { isIdentifier } from './domain/tables';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
const roundedNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const smallNumber = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
const plainNumber = new Intl.NumberFormat(undefined, { useGrouping: false });

export const formatNumber = (value: number) => number.format(value);

/** For results of divisions, which can have very many digits. */
export const formatRounded = (value: number) =>
  Math.abs(value) >= 1 || value === 0 ? roundedNumber.format(value) : smallNumber.format(value);

/** For changes, so it always has a sign. */
export const formatPercent = (value: number) =>
  `${value > 0 ? '+' : ''}${formatNumber(Number(value.toFixed(1)))}%`;

export function formatCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
}

/** Writes a number with its currency or percent sign. */
export function formatAmount(
  value: number,
  unit: string | undefined,
  format: (value: number) => string = formatNumber,
): string {
  if (unit === undefined) return format(value);
  if (unit === '%') return `${format(value)}%`;
  return `${value < 0 ? '-' : ''}${unit}${format(Math.abs(value))}`;
}

/** Writes a value of a table with the unit of its column. */
export function formatValue(
  value: CellValue | undefined,
  column: TableColumn | undefined,
  format: (value: number) => string = formatNumber,
): string {
  if (typeof value !== 'number' || !column) return formatCell(value);
  // Years and other numbers that name something have no separators.
  if (isIdentifier(column)) return plainNumber.format(value);
  return formatAmount(value, column.unit, format);
}
