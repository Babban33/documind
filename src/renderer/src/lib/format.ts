import type { CellValue, TableColumn } from '@shared/domain/documents';
import { isIdentifier } from '@shared/domain/tables';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
const compactNumber = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const formatNumber = (value: number) => number.format(value);

/** For axes, where long numbers do not fit. */
export const formatAxisNumber = (value: number) =>
  Math.abs(value) >= 10_000 ? compactNumber.format(value) : number.format(value);

const sizeUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];

export function formatSize(bytes: number): string {
  const power = Math.min(sizeUnits.length - 1, Math.floor(Math.log10(Math.max(1, bytes)) / 3));
  return new Intl.NumberFormat(undefined, {
    style: 'unit',
    unit: sizeUnits[power] ?? 'byte',
    unitDisplay: power === 0 ? 'long' : 'short',
    maximumFractionDigits: power < 2 ? 0 : 1,
  }).format(bytes / 1000 ** power);
}

/** Memory is sold in powers of 1024, unlike disk space. */
export const formatMemory = (bytes: number) => `${compactNumber.format(bytes / 1024 ** 3)} GB`;

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateAndTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const formatDate = (time: number) => date.format(time);
export const formatDateAndTime = (time: number) => dateAndTime.format(time);

export function formatCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
}

const roundedNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const smallNumber = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
const plainNumber = new Intl.NumberFormat(undefined, { useGrouping: false });

/** For results of divisions, which can have very many digits. */
export const formatRounded = (value: number) =>
  Math.abs(value) >= 1 || value === 0 ? roundedNumber.format(value) : smallNumber.format(value);

export const formatPercent = (value: number) =>
  `${value > 0 ? '+' : ''}${formatNumber(Number(value.toFixed(1)))}%`;

/** Writes a value of a table with the unit of its column. */
export function formatValue(
  value: CellValue | undefined,
  column: TableColumn | undefined,
  format: (value: number) => string = formatNumber,
): string {
  if (typeof value !== 'number' || !column) return formatCell(value);
  // Years and other numbers that name something have no separators.
  if (isIdentifier(column)) return plainNumber.format(value);
  const { unit } = column;
  if (unit === undefined) return format(value);
  return unit === '%'
    ? `${format(value)}%`
    : `${value < 0 ? '-' : ''}${unit}${format(Math.abs(value))}`;
}
