import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { DocumentFilter } from '@shared/domain/library';
import {
  type MeaningSearch,
  type SearchMode,
  searchModes,
  type SearchResult,
} from '@shared/domain/search';
import { type SearchTerms, useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { Select, TextInput } from '../../components/field';
import { Page } from '../../components/page';
import { EmptyState, ErrorState } from '../../components/states';
import { request } from '../../lib/api';
import { SourceLink } from '../content/source-link';
import { FolderFilter, StatusFilter, TypeFilter } from '../library/document-filters';
import { DateFilter } from './date-filter';
import { previewOf } from './preview';

const modeNames: Record<SearchMode, string> = {
  hybrid: 'Words and meaning',
  keyword: 'Words only',
  semantic: 'Meaning only',
};
const limit = 50;

export default function SearchPage() {
  const { route, navigate, replace } = useNavigation();
  const terms = route.area === 'search' ? route.terms : undefined;
  const [mode, setMode] = useState<SearchMode>(terms?.mode ?? 'hybrid');
  const [filter, setFilter] = useState<DocumentFilter>(terms?.filter ?? {});

  /** Applies a change at once to the results that are on screen. */
  const change = (changes: Partial<Omit<SearchTerms, 'query'>>) => {
    if (changes.mode) setMode(changes.mode);
    if (changes.filter) setFilter(changes.filter);
    if (terms) replace({ area: 'search', terms: { ...terms, ...changes } });
  };
  const search = (query: string) =>
    navigate(query ? { area: 'search', terms: { query, mode, filter } } : { area: 'search' });

  return (
    <Page title="Search">
      <div className="flex max-w-4xl flex-col gap-4">
        <div role="search" className="flex flex-col gap-2">
          <QueryForm key={terms?.query} initial={terms?.query ?? ''} onSearch={search} />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Search by"
              value={mode}
              onChange={(event) =>
                change({ mode: searchModes.find((known) => known === event.target.value) ?? mode })
              }
            >
              {searchModes.map((known) => (
                <option key={known} value={known}>
                  {modeNames[known]}
                </option>
              ))}
            </Select>
            <FolderFilter filter={filter} onChange={(next) => change({ filter: next })} />
            <TypeFilter filter={filter} onChange={(next) => change({ filter: next })} />
            <StatusFilter filter={filter} onChange={(next) => change({ filter: next })} />
            <DateFilter filter={filter} onChange={(next) => change({ filter: next })} />
          </div>
        </div>
        {terms ? <Results terms={terms} /> : <Introduction onSearch={search} />}
      </div>
    </Page>
  );
}

function QueryForm(props: { initial: string; onSearch: (query: string) => void }) {
  const [query, setQuery] = useState(props.initial);
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSearch(query.trim());
      }}
    >
      <TextInput
        type="search"
        aria-label="Search in documents"
        placeholder="Ask a question or enter exact words"
        className="h-10 min-w-0 grow px-3 text-base"
        maxLength={1000}
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Button type="submit" variant="primary" className="h-10">
        <Search size={16} aria-hidden />
        Search
      </Button>
    </form>
  );
}

/** Shown before the first search. */
function Introduction({ onSearch }: { onSearch: (query: string) => void }) {
  const queryClient = useQueryClient();
  const history = useQuery({
    queryKey: ['search', 'history'],
    queryFn: () => request('search.history', {}),
  });
  const clear = useMutation({
    mutationFn: () => request('search.clearHistory', {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['search', 'history'] }),
  });
  if (history.error) return <ErrorState error={history.error} />;
  if (!history.data) return null;
  if (history.data.length === 0) {
    return (
      <EmptyState title="Search inside your documents">
        Ask a question in your own words, or enter a name or number. Put text in quotation marks to
        find exactly that text.
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="history-title" className="flex flex-col gap-1 pt-2">
      <div className="flex items-center justify-between">
        <h2 id="history-title" className="font-medium">
          Recent searches
        </h2>
        <Button variant="quiet" onClick={() => clear.mutate()} disabled={clear.isPending}>
          Clear
        </Button>
      </div>
      {clear.error && <ErrorState error={clear.error} />}
      <ul>
        {history.data.map((query) => (
          <li key={query}>
            <button
              type="button"
              onClick={() => onSearch(query)}
              className="-mx-2 w-full truncate rounded-md px-2 py-1.5 text-left hover:bg-surface-subtle"
            >
              {query}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function useSearch(terms: SearchTerms) {
  return useQuery({
    queryKey: ['search', 'results', terms],
    queryFn: () => request('search.run', { ...terms, limit }),
  });
}

function Results({ terms }: { terms: SearchTerms }) {
  const all = useSearch(terms);
  // Words are found at once, but the model for the meaning may have to be loaded first.
  const words = useSearch({ ...terms, mode: terms.mode === 'hybrid' ? 'keyword' : terms.mode });
  const data = all.data ?? words.data;
  if (all.error) return <ErrorState error={all.error} onRetry={() => void all.refetch()} />;

  const count = data?.results.length ?? 0;
  const isWaiting = all.isFetching && !all.data;
  const summary =
    count === 0
      ? 'No passages found'
      : count === limit
        ? `The best ${limit} passages`
        : count === 1
          ? '1 passage'
          : `${count} passages`;
  return (
    <>
      <p role="status" className="flex items-center gap-2 text-text-muted">
        {isWaiting ? (
          <>
            <LoaderCircle size={16} className="animate-spin" aria-hidden />
            {count > 0 ? `${summary}. Searching by meaning` : 'Searching'}
          </>
        ) : (
          summary
        )}
      </p>
      {all.data && <MeaningNotice meaning={all.data.meaning} onRetry={() => void all.refetch()} />}
      {all.data && count === 0 && (
        <p className="text-text-muted">Try other words, or remove a filter.</p>
      )}
      <ol aria-label="Results" className="divide-y divide-border">
        {data?.results.map((result) => (
          <ResultItem key={result.chunkId} result={result} />
        ))}
      </ol>
    </>
  );
}

/** Explains why results by meaning are missing, and what helps. */
function MeaningNotice({ meaning, onRetry }: { meaning: MeaningSearch; onRetry: () => void }) {
  const { navigate } = useNavigation();
  const notices: Record<MeaningSearch, { text: string; action?: ReactNode } | undefined> = {
    used: undefined,
    skipped: undefined,
    incomplete: {
      text: 'DocuMind is still preparing some documents for search by meaning. They can only be found by their words until then.',
    },
    unavailable: {
      text: 'DocuMind needs an embedding model to search by meaning. Until then, it can only search for words.',
      action: <Button onClick={() => navigate({ area: 'settings' })}>Add a model</Button>,
    },
    failed: {
      text: 'Search by meaning did not work this time.',
      action: <Button onClick={onRetry}>Try again</Button>,
    },
  };
  const notice = notices[meaning];
  if (!notice) return null;
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-subtle px-4 py-2.5">
      <p>{notice.text}</p>
      {notice.action}
    </div>
  );
}

function ResultItem({ result }: { result: SearchResult }) {
  const { documentId, documentName, folderPath, versionNumber, location, text } = result;
  const source = { documentId, documentName, folderPath, versionNumber, location, excerpt: text };
  return (
    <li className="flex flex-col items-start gap-1 py-4">
      <SourceLink source={source} />
      <p className="max-w-prose break-words whitespace-pre-line">
        {previewOf(result).map((part, index) =>
          part.isMatch ? (
            <mark key={index}>{part.text}</mark>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </p>
      {folderPath && <p className="text-text-muted">{folderPath}</p>}
    </li>
  );
}
