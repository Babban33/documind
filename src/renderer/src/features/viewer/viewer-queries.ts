import { keepPreviousData, queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import type { SourceLocation } from '@shared/domain/location';
import type { OpenedDocument } from '@shared/domain/viewer';
import { request } from '../../lib/api';

/** Refreshed with the library, so that the page notices a new version. */
export function useOpenedDocument(
  documentId: number,
  versionNumber: number | undefined,
  target: SourceLocation | undefined,
) {
  return useQuery({
    queryKey: ['library', 'opened', documentId, versionNumber, target],
    queryFn: () =>
      request('viewer.open', {
        documentId,
        ...(versionNumber === undefined ? {} : { versionNumber }),
        ...(target ? { target } : {}),
      }),
    placeholderData: keepPreviousData,
  });
}

const versionOf = ({ document, versionNumber }: OpenedDocument) => ({
  documentId: document.id,
  versionNumber,
});

/** The content of a version never changes, except when it is read again. */
const unchanging = { staleTime: Infinity, gcTime: 60_000 };

export function usePageImage(opened: OpenedDocument, page: number, width: number) {
  return useQuery({
    queryKey: ['viewer', 'page', opened.revision, page, width],
    queryFn: () => request('viewer.page', { ...versionOf(opened), page, width }),
    ...unchanging,
  });
}

const blockSize = 100;

const blocksIn = (first: number, last: number) => {
  const start = Math.floor(first / blockSize);
  return Array.from({ length: Math.floor(last / blockSize) - start + 1 }, (_, i) => start + i);
};

/** Loads only the segments near the visible ones. */
export function useSegments(opened: OpenedDocument, first: number, last: number) {
  const blocks = blocksIn(first, last);
  const results = useQueries({
    queries: blocks.map((block) => ({
      queryKey: ['viewer', 'segments', opened.revision, block],
      queryFn: () =>
        request('viewer.segments', {
          ...versionOf(opened),
          offset: block * blockSize,
          limit: blockSize,
        }),
      ...unchanging,
    })),
  });
  return {
    error: results.find(({ error }) => error)?.error,
    segmentAt: (index: number) =>
      results[blocks.indexOf(Math.floor(index / blockSize))]?.data?.[index % blockSize],
  };
}

const cellBlock = (opened: OpenedDocument, sheet: string | undefined, block: number) =>
  queryOptions({
    queryKey: ['viewer', 'cells', opened.revision, sheet, block],
    queryFn: () =>
      request('viewer.cells', {
        ...versionOf(opened),
        ...(sheet === undefined ? {} : { sheet }),
        firstRow: block * blockSize,
        rowCount: blockSize,
      }),
    ...unchanging,
  });

export function useCells(
  opened: OpenedDocument,
  sheet: string | undefined,
  first: number,
  last: number,
) {
  const blocks = blocksIn(first, last);
  const results = useQueries({ queries: blocks.map((block) => cellBlock(opened, sheet, block)) });
  const { data: size, error } = useQuery(cellBlock(opened, sheet, 0));
  return {
    size,
    error: error ?? results.find((result) => result.error)?.error,
    textAt: (row: number, column: number) =>
      results[blocks.indexOf(Math.floor(row / blockSize))]?.data?.rows[row % blockSize]?.[column],
  };
}
