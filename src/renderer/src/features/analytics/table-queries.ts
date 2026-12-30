import { keepPreviousData, useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import type { ChartRequest } from '@shared/domain/chart-request';
import type { TrendRequest } from '@shared/domain/tables';
import { request } from '../../lib/api';

const tablesOnPage = 50;

export function useTables(filter: { name?: string; documentId?: number }) {
  return useInfiniteQuery({
    queryKey: ['library', 'tables', filter],
    queryFn: ({ pageParam }) =>
      request('tables.list', { ...filter, offset: pageParam, limit: tablesOnPage }),
    initialPageParam: 0,
    getNextPageParam: ({ total }, pages) =>
      pages.length * tablesOnPage < total ? pages.length * tablesOnPage : undefined,
    placeholderData: keepPreviousData,
  });
}

export function useTable(tableId: number) {
  return useQuery({
    queryKey: ['library', 'table', tableId],
    queryFn: () => request('tables.get', { tableId }),
  });
}

/** The rows of a table never change. New versions of a document have new tables. */
const unchanging = { staleTime: Infinity, gcTime: 60_000 };
const blockSize = 100;

export function useTableRows(tableId: number, first: number, last: number) {
  const start = Math.floor(first / blockSize);
  const blocks = Array.from(
    { length: Math.floor(last / blockSize) - start + 1 },
    (_, index) => start + index,
  );
  const results = useQueries({
    queries: blocks.map((block) => ({
      queryKey: ['tables', 'rows', tableId, block],
      queryFn: () =>
        request('tables.rows', { tableId, offset: block * blockSize, limit: blockSize }),
      ...unchanging,
    })),
  });
  return {
    error: results.find(({ error }) => error)?.error,
    rowAt: (index: number) =>
      results[blocks.indexOf(Math.floor(index / blockSize))]?.data?.[index % blockSize],
  };
}

export function useTableSummary(tableId: number) {
  return useQuery({
    queryKey: ['tables', 'summary', tableId],
    queryFn: () => request('tables.summary', { tableId }),
    ...unchanging,
  });
}

export function useTrend(tableId: number, trend: TrendRequest) {
  return useQuery({
    queryKey: ['tables', 'trend', tableId, trend],
    queryFn: () => request('tables.trend', { tableId, trend }),
    placeholderData: keepPreviousData,
    ...unchanging,
  });
}

export function useChart(tableId: number, chart: ChartRequest) {
  return useQuery({
    queryKey: ['tables', 'chart', tableId, chart],
    queryFn: () => request('tables.chart', { tableId, chart }),
    placeholderData: keepPreviousData,
    ...unchanging,
  });
}
