import { isEmptyMark } from '../../shared/domain/cells';
import type { CellValue } from '../../shared/domain/documents';

/** Whether a cell has no value. */
export const isBlank = (value: CellValue | undefined) =>
  value === null || value === undefined || (typeof value === 'string' && isEmptyMark(value));
