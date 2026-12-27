import type { CellValue } from '@shared/domain/documents';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
const compactNumber = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const formatNumber = (value: number) => number.format(value);

/** For axes, where long numbers do not fit. */
export const formatAxisNumber = (value: number) =>
  Math.abs(value) >= 10_000 ? compactNumber.format(value) : number.format(value);

export function formatCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
}
