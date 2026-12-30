import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ValueKind } from '@shared/domain/insights';
import { request } from '../../lib/api';

// The application refreshes every query that starts with `library` when something changes.

const itemsOnPage = 50;
const nextPage = ({ total }: { total: number }, pages: unknown[]) =>
  pages.length * itemsOnPage < total ? pages.length * itemsOnPage : undefined;

export function useRelatedDocuments(documentId: number) {
  return useQuery({
    queryKey: ['library', 'related', documentId],
    queryFn: () => request('documents.related', { documentId }),
  });
}

export function useTopics(folderId: number | undefined) {
  return useQuery({
    queryKey: ['library', 'topics', folderId],
    queryFn: () => request('topics.get', folderId === undefined ? {} : { folderId }),
    placeholderData: keepPreviousData,
  });
}

export function useSharedTexts(documentId: number | undefined) {
  return useInfiniteQuery({
    queryKey: ['library', 'shared', documentId],
    queryFn: ({ pageParam }) =>
      request('shared.list', { documentId, offset: pageParam, limit: itemsOnPage }),
    initialPageParam: 0,
    getNextPageParam: nextPage,
  });
}

export function useSharedPassages(firstId: number, secondId: number) {
  return useQuery({
    queryKey: ['library', 'passages', firstId, secondId],
    queryFn: () => request('shared.passages', { firstId, secondId }),
  });
}

export interface ValueFilter {
  kind?: ValueKind | undefined;
  documentId?: number | undefined;
  text?: string | undefined;
}

export function useFoundValues(filter: ValueFilter) {
  return useInfiniteQuery({
    queryKey: ['library', 'values', filter],
    queryFn: ({ pageParam }) =>
      request('values.list', { ...filter, offset: pageParam, limit: itemsOnPage }),
    initialPageParam: 0,
    getNextPageParam: nextPage,
    placeholderData: keepPreviousData,
  });
}

export function useValueSources(value: { kind: ValueKind; key: string; documentId?: number }) {
  return useQuery({
    queryKey: ['library', 'value sources', value],
    queryFn: () => request('values.sources', value),
  });
}

export function useNames(documentId: number) {
  return useQuery({
    queryKey: ['library', 'names', documentId],
    queryFn: () => request('names.get', { documentId }),
  });
}

export function useComparison(documentIds: number[]) {
  return useQuery({
    queryKey: ['library', 'comparison', documentIds],
    queryFn: () => request('comparison.get', { documentIds }),
  });
}

export function useComparedFacts(documentIds: number[]) {
  return useQuery({
    queryKey: ['library', 'compared facts', documentIds],
    queryFn: () => request('comparison.facts', { documentIds }),
  });
}
