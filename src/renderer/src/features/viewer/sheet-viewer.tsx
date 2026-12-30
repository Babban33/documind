import { useCallback, useMemo, useState } from 'react';
import { columnName, parseRange } from '@shared/domain/cells';
import { Select } from '../../components/field';
import { Grid } from '../../components/grid';
import { ErrorState, LoadingState } from '../../components/states';
import { formatNumber } from '../../lib/format';
import type { ViewerProps } from './viewer-page';
import { useCells } from './viewer-queries';

/** Shows a sheet as a grid, with the names of its rows and columns. */
export function SheetViewer({ opened, target }: ViewerProps) {
  const location = target?.location.kind === 'cells' ? target.location : undefined;
  const [sheet, setSheet] = useState(location?.sheet ?? undefined);
  const { size, error } = useCells(opened, sheet, 0, 0);

  if (error) return <ErrorState error={error} />;
  if (!size) {
    return (
      <div className="px-6">
        <LoadingState label="Opening the sheet" />
      </div>
    );
  }
  const isTargetSheet = location !== undefined && location.sheet === size.sheet;
  return (
    <div className="flex min-h-0 grow flex-col">
      <div className="flex items-center gap-4 border-b border-border px-6 py-2 text-text-muted">
        {size.sheets.length > 1 && (
          <Select
            aria-label="Sheet"
            value={size.sheet ?? ''}
            onChange={(event) => setSheet(event.target.value)}
            className="max-w-xs"
          >
            {size.sheets.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        )}
        <p>
          {formatNumber(size.rowCount)} rows, {formatNumber(size.columnCount)} columns
        </p>
      </div>
      <SheetGrid
        // A new sheet starts at the top.
        key={size.sheet}
        opened={opened}
        sheet={size.sheet ?? undefined}
        rowCount={size.rowCount}
        columnCount={size.columnCount}
        range={isTargetSheet ? location.range : undefined}
      />
    </div>
  );
}

interface SheetGridProps {
  opened: ViewerProps['opened'];
  sheet: string | undefined;
  rowCount: number;
  columnCount: number;
  /** The cells to show and mark. */
  range: string | undefined;
}

function SheetGrid({ opened, sheet, rowCount, columnCount, range }: SheetGridProps) {
  const [visible, setVisible] = useState({ first: 0, last: 0 });
  const { error, textAt } = useCells(opened, sheet, visible.first, visible.last);
  const onRowsChange = useCallback(
    (first: number, last: number) => setVisible({ first, last }),
    [],
  );
  const marked = useMemo(() => (range === undefined ? undefined : parseRange(range)), [range]);
  if (error) return <ErrorState error={error} />;
  return (
    <Grid
      label={sheet ?? 'Cells'}
      rowCount={rowCount}
      columnCount={columnCount}
      columnHeader={columnName}
      rowHeader={(row) => row + 1}
      cell={textAt}
      marked={marked}
      onRowsChange={onRowsChange}
      className="min-h-0 grow"
    />
  );
}
