import {
  type CellTarget,
  columnSource,
  rowSource,
  type TableItem,
  type TableRow,
} from '@shared/domain/tables';
import { useNavigation } from '../../app/navigation';

/** Opens the document at the place where a row, a cell or a column comes from. */
export function useOpenSource(table: TableItem) {
  const { navigate } = useNavigation();
  const { documentId, versionNumber } = table;
  const open = (target: CellTarget) =>
    navigate({ area: 'document', documentId, versionNumber, target });
  return {
    openRow: (row: Omit<TableRow, 'cells'>, column?: number) => open(rowSource(table, row, column)),
    openColumn: (column: number) => open(columnSource(table, column)),
  };
}
