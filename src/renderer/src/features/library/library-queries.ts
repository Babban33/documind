import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DocumentFilter, ImportResult } from '@shared/domain/library';
import type { Result } from '@shared/ipc/contract';
import { request, RequestError } from '../../lib/api';

// The application refreshes every query that starts with `library` when something changes.

export function useActivity() {
  return useQuery({
    queryKey: ['library', 'activity'],
    queryFn: () => request('activity.get', {}),
  });
}

export function useDocuments(filter: DocumentFilter, offset: number, limit: number) {
  return useQuery({
    queryKey: ['library', 'documents', filter, offset, limit],
    queryFn: () => request('documents.list', { filter, offset, limit }),
    placeholderData: keepPreviousData,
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
