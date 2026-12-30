import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, useEffect, useRef } from 'react';
import type { CellRange } from '@shared/domain/cells';
import { classNames } from '../lib/class-names';

const rowHeight = 28;
const columnWidth = 144;
const numberWidth = 56;

interface GridProps {
  label: string;
  rowCount: number;
  columnCount: number;
  columnHeader: (column: number) => string;
  rowHeader: (row: number) => ReactNode;
  cell: (row: number, column: number) => string | undefined;
  /** Columns with numbers are easier to compare if they end at the same place. */
  isNumeric?: (column: number) => boolean;
  /** Called when a cell is clicked. The row header has to offer the same for the keyboard. */
  onOpen?: (row: number, column: number) => void;
  /** Rows that look different, such as totals. */
  isMuted?: (row: number) => boolean;
  /** The cells to show and mark. */
  marked?: CellRange | undefined;
  /** Called with the rows on screen, to load them. */
  onRowsChange: (first: number, last: number) => void;
  className?: string;
}

/** Draws only the cells on screen, so that it stays fast with very large tables. */
export function Grid(props: GridProps) {
  const { label, rowCount, columnCount, marked, onRowsChange } = props;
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
  const first = visibleRows[0]?.index ?? 0;
  const last = visibleRows.at(-1)?.index ?? 0;
  useEffect(() => onRowsChange(first, last), [onRowsChange, first, last]);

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
      aria-label={label}
      aria-rowcount={rowCount + 1}
      aria-colcount={columnCount + 1}
      tabIndex={0}
      className={classNames(
        'overflow-auto bg-surface -outline-offset-2 tabular-nums',
        props.className,
      )}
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
              title={props.columnHeader(index)}
              className={classNames(
                'absolute truncate border-r border-b border-border px-2 py-1',
                props.isNumeric ? props.isNumeric(index) && 'text-right' : 'text-center',
              )}
              style={{ left: `${start}px`, width: `${columnWidth}px`, height: `${rowHeight}px` }}
            >
              {props.columnHeader(index)}
            </span>
          ))}
        </div>
        {visibleRows.map(({ index: row, start: top }) => (
          <div
            key={row}
            role="row"
            aria-rowindex={row + 2}
            className={classNames('absolute left-0 w-full', props.isMuted?.(row) && 'italic')}
            style={{ top: `${top}px`, height: `${rowHeight}px` }}
          >
            <span
              role="rowheader"
              className={classNames(
                heading,
                'sticky left-0 z-1 block h-full border-r border-b border-border px-2 py-1 text-right not-italic',
              )}
              style={{ width: `${numberWidth}px` }}
            >
              {props.rowHeader(row)}
            </span>
            {visibleColumns.map(({ index: column, start: left }) => {
              const text = props.cell(row, column);
              const { onOpen } = props;
              return (
                <span
                  key={column}
                  role="gridcell"
                  aria-colindex={column + 2}
                  title={text}
                  data-marked={isMarked(row, column) || undefined}
                  onClick={onOpen && (() => onOpen(row, column))}
                  className={classNames(
                    'absolute top-0 h-full truncate border-r border-b border-border px-2 py-1',
                    isMarked(row, column) && 'bg-evidence text-on-evidence',
                    props.isNumeric?.(column) && 'text-right',
                    onOpen && 'cursor-pointer hover:bg-surface-subtle',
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
