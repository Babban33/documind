import { useState } from 'react';
import type { TableItem } from '@shared/domain/tables';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { TextInput } from '../../components/field';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState } from '../../components/states';
import { type Column, Table } from '../../components/table';
import { formatNumber } from '../../lib/format';
import { TablePage } from './table-page';
import { useTables } from './table-queries';

export default function AnalyticsPage() {
  const { route } = useNavigation();
  const tableId = route.area === 'analytics' ? route.tableId : undefined;
  return tableId === undefined ? <TableList /> : <TablePage key={tableId} tableId={tableId} />;
}

function TableList() {
  const { navigate } = useNavigation();
  const [name, setName] = useState('');
  const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useTables(
    name.trim() === '' ? {} : { name: name.trim() },
  );
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const total = data?.pages[0]?.total ?? 0;

  const columns: Column<TableItem>[] = [
    {
      header: 'Table',
      cell: ({ id, name: tableName, confirmed }) => (
        <span className="flex items-baseline gap-2">
          <button
            type="button"
            onClick={() => navigate({ area: 'analytics', tableId: id })}
            className="rounded-sm text-left font-medium hover:underline"
          >
            {tableName}
          </button>
          {!confirmed && <span className="text-warning">Not checked yet</span>}
        </span>
      ),
    },
    {
      header: 'Document',
      cell: ({ documentName, folderPath }) => (
        <>
          {documentName} <span className="text-text-muted">{folderPath}</span>
        </>
      ),
    },
    { header: 'Rows', cell: ({ rowCount }) => formatNumber(rowCount), align: 'right' },
    { header: 'Columns', cell: (table) => formatNumber(table.columns.length), align: 'right' },
  ];

  return (
    <Page title="Analytics">
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      {!data && !error && <LoadingState />}
      {data && total === 0 && name.trim() === '' && (
        <EmptyState
          title="No data tables yet"
          action={
            <Button variant="primary" onClick={() => navigate({ area: 'library' })}>
              Open the library
            </Button>
          }
        >
          Add spreadsheets, CSV files, or Word and PDF documents with tables. DocuMind finds the
          tables in them and calculates totals, averages and trends.
        </EmptyState>
      )}
      {data && (total > 0 || name.trim() !== '') && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <TextInput
              type="search"
              aria-label="Filter tables by name"
              placeholder="Filter by table or document"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-72"
            />
            <p className="text-text-muted">
              {total === 1 ? '1 table' : `${formatNumber(total)} tables`}
            </p>
          </div>
          {total === 0 ? (
            <p className="py-6 text-text-muted">No tables match this filter.</p>
          ) : (
            <Table caption="Tables" columns={columns} rows={items} rowKey={({ id }) => id} />
          )}
          {hasNextPage && (
            <div>
              <Button onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
                Show more tables
              </Button>
            </div>
          )}
        </div>
      )}
    </Page>
  );
}
