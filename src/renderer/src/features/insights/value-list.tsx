import { ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { buildSurface } from '@shared/a2ui';
import { type FoundValue, nameKinds, type ValueKind, valueKinds } from '@shared/domain/insights';
import type { ExploreView } from '../../app/navigation';
import { Button } from '../../components/button';
import { Select, TextInput } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { classNames } from '../../lib/class-names';
import { formatCount, formatNumber } from '../../lib/format';
import { Surface } from '../content/surface';
import { useFoundValues, useValueSources } from './insight-queries';
import { NameSearch } from './name-search';

const kindNames: Record<ValueKind, { one: string; many: string }> = {
  field: { one: 'Labelled value', many: 'Labelled values' },
  date: { one: 'Date', many: 'Dates' },
  amount: { one: 'Amount', many: 'Amounts' },
  reference: { one: 'Reference number', many: 'Reference numbers' },
  email: { one: 'Email address', many: 'Email addresses' },
  phone: { one: 'Phone number', many: 'Phone numbers' },
  url: { one: 'Web address', many: 'Web addresses' },
  account: { one: 'Bank account', many: 'Bank accounts' },
  person: { one: 'Person', many: 'People' },
  organisation: { one: 'Organisation', many: 'Organisations' },
  place: { one: 'Place', many: 'Places' },
};

interface ValueListProps {
  view: ExploreView;
  onChange: (changes: ExploreView) => void;
}

/** Names and values from the text of documents, each with the passages that contain it. */
export function ValueList({ view, onChange }: ValueListProps) {
  const { documentId, kind, opened } = view;
  const text = view.text?.trim() || undefined;
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useFoundValues({
    documentId,
    kind,
    text,
  });
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const [first] = data?.pages ?? [];
  const counts = new Map(first?.kinds.map((found) => [found.kind, found.count]));
  const hasNames = nameKinds.some((name) => counts.has(name));

  return (
    <div className="flex flex-col gap-4">
      {documentId === undefined ? (
        !hasNames && (
          <p className="max-w-prose text-text-muted">
            Dates, amounts and other values are found when a document is added. Names of people,
            organisations and places are found by the language model. To start that, open the names
            and values of a document from its details in the library.
          </p>
        )
      ) : (
        <NameSearch documentId={documentId} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Kind"
          value={kind ?? ''}
          onChange={(event) =>
            onChange({
              kind: valueKinds.find((known) => known === event.target.value),
              opened: undefined,
            })
          }
        >
          <option value="">All kinds</option>
          {valueKinds
            .filter((known) => counts.has(known) || known === kind)
            .map((known) => (
              <option key={known} value={known}>
                {kindNames[known].many} ({formatNumber(counts.get(known) ?? 0)})
              </option>
            ))}
        </Select>
        <TextInput
          type="search"
          aria-label="Filter values"
          placeholder="Filter by name or value"
          className="w-64"
          maxLength={200}
          value={view.text ?? ''}
          onChange={(event) => onChange({ text: event.target.value, opened: undefined })}
        />
        {first && <p className="pl-2 text-text-muted">{formatCount(first.total, 'value')}</p>}
      </div>
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      {!data && !error && <LoadingState />}
      {data && items.length === 0 && (
        <p className="text-text-muted">
          {text || kind ? 'Nothing matches these filters.' : 'No names or values were found.'}
        </p>
      )}
      {items.length > 0 && (
        <ul aria-label="Names and values" className="rounded-lg border border-border bg-surface">
          {items.map((item) => {
            const id = `${item.kind} ${item.key}`;
            return (
              <Value
                key={id}
                item={item}
                documentId={documentId}
                isOpen={id === opened}
                onToggle={() => onChange({ opened: id === opened ? undefined : id })}
              />
            );
          })}
        </ul>
      )}
      {hasNextPage && (
        <div>
          <Button onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}

interface ValueProps {
  item: FoundValue;
  documentId: number | undefined;
  isOpen: boolean;
  onToggle: () => void;
}

function Value({ item, documentId, isOpen, onToggle }: ValueProps) {
  const { kind, label, value, documentCount, passageCount } = item;
  return (
    <li className="border-b border-border last:border-0">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="grid w-full grid-cols-[1rem_minmax(0,1fr)_9rem_8rem] items-start gap-3 px-3 py-2 text-left hover:bg-surface-subtle"
      >
        <ChevronRight
          size={16}
          aria-hidden
          className={classNames(
            'mt-0.5 text-text-muted transition-transform',
            isOpen && 'rotate-90',
          )}
        />
        <span className="break-words">
          {label && <span className="text-text-muted">{label}: </span>}
          <span className="font-medium">{value}</span>
        </span>
        <span className="text-text-muted">{kindNames[kind].one}</span>
        <span className="text-right text-text-muted tabular-nums">
          {documentId === undefined
            ? formatCount(documentCount, 'document')
            : formatCount(passageCount, 'passage')}
        </span>
      </button>
      {isOpen && <ValueSources item={item} documentId={documentId} />}
    </li>
  );
}

function ValueSources({ item, documentId }: Pick<ValueProps, 'item' | 'documentId'>) {
  const { kind, key } = item;
  const { data, error } = useValueSources({
    kind,
    key,
    ...(documentId === undefined ? {} : { documentId }),
  });
  const messages = useMemo(
    () =>
      data &&
      buildSurface(
        'value',
        data.map((source) => ({ component: 'EvidenceCard', source })),
      ),
    [data],
  );
  return (
    <div className="px-10 pt-1 pb-4">
      {error && <ErrorState error={error} />}
      {!data && !error && <LoadingState />}
      {messages && <Surface messages={messages} />}
    </div>
  );
}
