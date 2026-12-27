import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, useState } from 'react';
import { columnName, parseRange } from '@shared/domain/cells';
import { Select } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { classNames } from '../../lib/class-names';
import { formatNumber } from '../../lib/format';
import type { ViewerProps } from './viewer-page';
import { useCells } from './viewer-queries';

const rowHeight = 28;
const columnWidth = 144;
const numberWidth = 56;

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
  const marked = range === undefined ? undefined : parseRange(range);
  const firstRow = marked?.firstRow;
  const firstColumn = marked?.firstColumn;
  const scroller = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- the React compiler is not used
  const rows = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    scrollMargin: rowHeight,
    overscan: 10,
  });
  const columns = useVirtualizer({
    horizontal: true,
    count: columnCount,
    getScrollElement: () => scroller.current,
    estimateSize: () => columnWidth,
    scrollMargin: numberWidth,
    overscan: 3,
  });
  useEffect(() => {
    if (firstRow !== undefined) rows.scrollToIndex(firstRow, { align: 'center' });
    if (firstColumn !== undefined) columns.scrollToIndex(firstColumn, { align: 'center' });
  }, [rows, columns, firstRow, firstColumn]);

  const visibleRows = rows.getVirtualItems();
  const visibleColumns = columns.getVirtualItems();
  const { error, textAt } = useCells(
    opened,
    sheet,
    visibleRows[0]?.index ?? 0,
    visibleRows.at(-1)?.index ?? 0,
  );
  if (error) return <ErrorState error={error} />;

  const isMarked = (row: number, column: number) =>
    marked !== undefined &&
    row >= marked.firstRow &&
    row <= marked.lastRow &&
    column >= marked.firstColumn &&
    column <= marked.lastColumn;
  const heading = 'bg-surface-subtle text-text-muted';

  return (
    <div
      ref={scroller}
      role="grid"
      aria-label={sheet ?? 'Cells'}
      aria-rowcount={rowCount + 1}
      aria-colcount={columnCount + 1}
      tabIndex={0}
      className="min-h-0 grow overflow-auto bg-surface -outline-offset-2 tabular-nums"
    >
      <div
        role="presentation"
        className="relative"
        style={{
          height: `${rows.getTotalSize() + rowHeight}px`,
          width: `${columns.getTotalSize() + numberWidth}px`,
        }}
      >
        <div
          role="row"
          aria-rowindex={1}
          className={classNames(heading, 'sticky top-0 z-2')}
          style={{ height: `${rowHeight}px` }}
        >
          {visibleColumns.map(({ index, start }) => (
            <span
              key={index}
              role="columnheader"
              aria-colindex={index + 2}
              className="absolute border-r border-b border-border py-1 text-center"
              style={{ left: `${start}px`, width: `${columnWidth}px`, height: `${rowHeight}px` }}
            >
              {columnName(index)}
            </span>
          ))}
        </div>
        {visibleRows.map(({ index: row, start: top }) => (
          <div
            key={row}
            role="row"
            aria-rowindex={row + 2}
            className="absolute left-0 w-full"
            style={{ top: `${top}px`, height: `${rowHeight}px` }}
          >
            <span
              role="rowheader"
              className={classNames(
                heading,
                'sticky left-0 z-1 block h-full border-r border-b border-border px-2 py-1 text-right',
              )}
              style={{ width: `${numberWidth}px` }}
            >
              {row + 1}
            </span>
            {visibleColumns.map(({ index: column, start: left }) => {
              const text = textAt(row, column);
              return (
                <span
                  key={column}
                  role="gridcell"
                  aria-colindex={column + 2}
                  title={text}
                  data-marked={isMarked(row, column) || undefined}
                  className={classNames(
                    'absolute top-0 h-full truncate border-r border-b border-border px-2 py-1',
                    isMarked(row, column) && 'bg-evidence text-on-evidence',
                  )}
                  style={{ left: `${left}px`, width: `${columnWidth}px` }}
                >
                  {text}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
