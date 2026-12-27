import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { DocumentFilter, DocumentItem, ImportResult } from '@shared/domain/library';
import type { Result } from '@shared/ipc/contract';
import { request, RequestError } from '../../lib/api';

// The application refreshes every query that starts with `library` when something changes.

export function useActivity() {
  return useQuery({
    queryKey: ['library', 'activity'],
    queryFn: () => request('activity.get', {}),
  });
}

export function useFolders() {
  return useQuery({
    queryKey: ['library', 'folders'],
    queryFn: () => request('folders.list', {}),
  });
}

const pageSize = 100;

const documentPage = (filter: DocumentFilter, page: number) =>
  queryOptions({
    queryKey: ['library', 'documents', filter, page],
    queryFn: () => request('documents.list', { filter, offset: page * pageSize, limit: pageSize }),
  });

/** Loads only the part of the list that is on screen, and the first page for the total. */
export function useDocuments(filter: DocumentFilter, firstVisible: number, lastVisible: number) {
  const first = useQuery({ ...documentPage(filter, 0), placeholderData: keepPreviousData });
  const pages: number[] = [];
  for (let page = Math.floor(firstVisible / pageSize); page * pageSize <= lastVisible; page += 1) {
    if (page > 0) pages.push(page);
  }
  const others = useQueries({ queries: pages.map((page) => documentPage(filter, page)) });
  return {
    total: first.data?.total,
    error: first.error,
    retry: () => void first.refetch(),
    documentAt: (index: number): DocumentItem | undefined => {
      const page = Math.floor(index / pageSize);
      const data = page === 0 ? first.data : others[pages.indexOf(page)]?.data;
      return data?.items[index % pageSize];
    },
  };
}

export function useDocument(documentId: number) {
  return useQuery({
    queryKey: ['library', 'document', documentId],
    queryFn: () => request('documents.get', { documentId }),
  });
}

export function useImportIssues() {
  return useQuery({
    queryKey: ['library', 'issues'],
    queryFn: () => request('import.issues', {}),
  });
}

/** Runs a change to the library and refreshes what is on screen. */
export function useLibraryAction<Input, Output>(action: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['library'] }),
  });
}

export async function importDropped(files: File[]): Promise<ImportResult> {
  const result = (await window.documind.importDropped(files)) as Result<ImportResult>;
  if (!result.ok) throw new RequestError(result.error);
  return result.value;
}
