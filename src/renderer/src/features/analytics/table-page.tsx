import { useCallback, useState } from 'react';
import { describeLocation } from '@shared/domain/source';
import type { TableItem } from '@shared/domain/tables';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { Grid } from '../../components/grid';
import { Page } from '../../components/page';
import { ErrorState, LoadingState } from '../../components/states';
import { Tabs } from '../../components/tabs';
import { request } from '../../lib/api';
import { formatNumber, formatValue } from '../../lib/format';
import { useLibraryAction } from '../library/library-queries';
import { TableChart } from './table-chart';
import { TableStatistics } from './table-statistics';
import { TableTrend } from './table-trend';
import { useOpenSource } from './use-open-source';
import { useTable, useTableRows, useTableSummary } from './table-queries';

export function TablePage({ tableId }: { tableId: number }) {
  const { back, navigate } = useNavigation();
  const { data: table, error } = useTable(tableId);
  return (
    <Page
      title={table?.name ?? 'Table'}
      onBack={back ?? (() => navigate({ area: 'analytics' }))}
      actions={
        table && (
          <Button
            onClick={() =>
              navigate({
                area: 'document',
                documentId: table.documentId,
                versionNumber: table.versionNumber,
                target: { location: table.location, excerpt: '' },
              })
            }
          >
            Open document
          </Button>
        )
      }
    >
      {error && <ErrorState error={error} />}
      {!table && !error && <LoadingState />}
      {table && (
        <div className="flex h-full flex-col gap-4">
          <p className="text-text-muted">
            <span className="font-medium text-text">{table.documentName}</span>{' '}
            {describeLocation(table.location)}
            {table.folderPath && ` in ${table.folderPath}`}. {formatNumber(table.rowCount)} rows.
          </p>
          {table.confirmed ? <Results table={table} /> : <Unconfirmed table={table} />}
        </div>
      )}
    </Page>
  );
}

/** A table that was guessed from the layout of a page. */
function Unconfirmed({ table }: { table: TableItem }) {
  const { back, replace } = useNavigation();
  const { id: tableId } = table;
  const confirm = useLibraryAction(() => request('tables.confirm', { tableId }));
  const remove = useLibraryAction(() => request('tables.remove', { tableId }));
  const error = confirm.error ?? remove.error;
  return (
    <>
      <section
        aria-label="Check this table"
        className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-surface-subtle px-4 py-3"
      >
        <p className="max-w-prose">
          <strong className="font-semibold">Compare this table with the document.</strong> PDF files
          do not say where tables are, so DocuMind read it from the layout of the page. It is used
          for calculations after you confirm it.
        </p>
        <div className="flex gap-2">
          <Button
            variant="primary"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(undefined)}
          >
            The table is right
          </Button>
          <Button
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => (back ? back() : replace({ area: 'analytics' })),
              })
            }
          >
            Discard table
          </Button>
        </div>
      </section>
      {error && <ErrorState error={error} />}
      <Rows table={table} />
    </>
  );
}

function Results({ table }: { table: TableItem }) {
  const { data: summary, error } = useTableSummary(table.id);
  if (error) return <ErrorState error={error} />;
  const hasTrend = summary && (summary.periodColumn !== null || summary.periodColumns.length > 0);
  return (
    <Tabs
      label="Views of the table"
      tabs={[
        {
          id: 'statistics',
          label: 'Statistics',
          content: summary ? (
            <TableStatistics table={table} summary={summary} />
          ) : (
            <LoadingState label="Calculating" />
          ),
        },
        ...(summary
          ? [
              {
                id: 'chart',
                label: 'Chart',
                content: <TableChart table={table} summary={summary} />,
              },
            ]
          : []),
        ...(hasTrend
          ? [
              {
                id: 'trend',
                label: 'Trend',
                content: <TableTrend table={table} summary={summary} />,
              },
            ]
          : []),
        { id: 'rows', label: 'Rows', content: <Rows table={table} /> },
      ]}
    />
  );
}

function Rows({ table }: { table: TableItem }) {
  const [range, setRange] = useState({ first: 0, last: 0 });
  const { error, rowAt } = useTableRows(table.id, range.first, range.last);
  const { openRow } = useOpenSource(table);
  const onRowsChange = useCallback((first: number, last: number) => setRange({ first, last }), []);
  const open = (index: number, column?: number) => {
    const row = rowAt(index);
    if (row) openRow(row, column);
  };
  if (error) return <ErrorState error={error} />;
  return (
    <Grid
      label={table.name}
      rowCount={table.rowCount}
      columnCount={table.columns.length}
      columnHeader={(column) => table.columns[column]?.name ?? ''}
      rowHeader={(index) => {
        const isSheet = table.location.kind === 'cells';
        const number = (isSheet && rowAt(index)?.sourceRow) || index + 1;
        return (
          <button
            type="button"
            aria-label={`Open row ${number} in the document`}
            onClick={() => open(index)}
            className="underline-offset-2 hover:text-text hover:underline"
          >
            {number}
          </button>
        );
      }}
      cell={(index, column) => formatValue(rowAt(index)?.cells[column], table.columns[column])}
      isNumeric={(column) => table.columns[column]?.type === 'number'}
      onOpen={open}
      onRowsChange={onRowsChange}
      className="h-[calc(100vh-16rem)] min-h-64 rounded-lg border border-border"
    />
  );
}
