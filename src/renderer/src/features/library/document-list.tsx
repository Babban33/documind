import { useVirtualizer } from '@tanstack/react-virtual';
import { MoreHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { mostCompared } from '@shared/domain/insights';
import type { DocumentFilter, DocumentItem } from '@shared/domain/library';
import { useNavigation } from '../../app/navigation';
import { Button, IconButton } from '../../components/button';
import { Menu } from '../../components/menu';
import { ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { classNames } from '../../lib/class-names';
import { formatDate, formatNumber } from '../../lib/format';
import type { DocumentActions } from './document-actions';
import { typeNames } from './document-names';
import { DocumentStatusLabel } from './document-status';
import { useDocuments } from './library-queries';

const rowHeight = 40;
// The type and the date are left out when there is little room, for example next to the details.
const columns =
  'grid grid-cols-[1.25rem_minmax(8rem,1fr)_minmax(6rem,11rem)_2rem] items-center gap-3 px-3 @2xl:grid-cols-[1.25rem_minmax(8rem,1fr)_minmax(6rem,14rem)_6.5rem_6.5rem_2rem]';
const wideOnly = 'hidden @2xl:block';

interface DocumentListProps {
  filter: DocumentFilter;
  selected: ReadonlySet<number>;
  onSelect: (documentIds: Iterable<number>) => void;
  /** The document whose details are open. */
  activeId: number | undefined;
  onOpenDetails: (documentId: number) => void;
  actions: DocumentActions;
}

/** Draws only the rows on screen, so that it stays fast with many thousands of documents. */
export function DocumentList(props: DocumentListProps) {
  const { filter, selected, onSelect, activeId, onOpenDetails, actions } = props;
  const { navigate } = useNavigation();
  const scroller = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: 0 });
  const { total, error, retry, documentAt } = useDocuments(filter, range.first, range.last);
  // eslint-disable-next-line react-hooks/incompatible-library -- the React compiler is not used
  const virtualizer = useVirtualizer({
    count: total ?? 0,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 12,
    onChange: ({ range: visible }) => {
      const first = Math.max(0, (visible?.startIndex ?? 0) - 12);
      const last = (visible?.endIndex ?? 0) + 12;
      setRange((previous) =>
        previous.first === first && previous.last === last ? previous : { first, last },
      );
    },
  });

  if (error) return <ErrorState error={error} onRetry={retry} />;
  if (total === undefined) return <LoadingState />;
  if (total === 0) {
    return <p className="py-6 text-text-muted">No documents match these filters.</p>;
  }

  const selectAll = async () => {
    onSelect(selected.size > 0 ? [] : await request('documents.ids', { filter }));
  };

  return (
    <div className="flex min-h-0 grow flex-col gap-2">
      {/* The actions take several lines in a small window, so that the details never cover them. */}
      <div className="flex min-h-8 flex-wrap items-center gap-2 text-text-muted">
        {selected.size === 0 ? (
          <p>{total === 1 ? '1 document' : `${formatNumber(total)} documents`}</p>
        ) : (
          <>
            <p className="pr-2 font-medium text-text">{formatNumber(selected.size)} selected</p>
            {selected.size > 1 && (
              <Button
                disabled={selected.size > mostCompared}
                title={
                  selected.size > mostCompared
                    ? `Select at most ${mostCompared} documents to compare them.`
                    : undefined
                }
                onClick={() => navigate({ area: 'compare', documentIds: [...selected] })}
              >
                Compare
              </Button>
            )}
            <Button onClick={() => actions.reprocess([...selected])}>Process again</Button>
            <Button
              variant="danger"
              onClick={() => actions.askToRemove({ documentIds: [...selected] })}
            >
              Remove
            </Button>
          </>
        )}
      </div>
      <div
        role="table"
        aria-label="Documents"
        aria-rowcount={total + 1}
        className="@container flex min-h-0 grow flex-col overflow-hidden rounded-lg border border-border bg-surface"
      >
        <div role="rowgroup" className="border-b border-border text-text-muted">
          <div
            role="row"
            aria-rowindex={1}
            className={classNames(columns, 'h-9 font-medium [scrollbar-gutter:stable]')}
          >
            <span role="columnheader">
              <input
                type="checkbox"
                aria-label="Select all documents in the list"
                className="block accent-primary"
                checked={selected.size > 0}
                ref={(box) => {
                  if (box) box.indeterminate = selected.size > 0 && selected.size < total;
                }}
                onChange={() => void selectAll()}
              />
            </span>
            <span role="columnheader">Name</span>
            <span role="columnheader">Status</span>
            <span role="columnheader" className={wideOnly}>
              Type
            </span>
            <span role="columnheader" className={wideOnly}>
              Changed
            </span>
            <span role="columnheader">
              <span className="sr-only">Actions</span>
            </span>
          </div>
        </div>
        <div role="rowgroup" ref={scroller} tabIndex={-1} className="min-h-0 grow overflow-y-auto">
          <div
            role="presentation"
            className="relative"
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {virtualizer.getVirtualItems().map(({ index, start }) => {
              const document = documentAt(index);
              return (
                <div
                  key={document?.id ?? `loading-${index}`}
                  role="row"
                  aria-rowindex={index + 2}
                  style={{ transform: `translateY(${start}px)`, height: `${rowHeight}px` }}
                  className={classNames(
                    columns,
                    'absolute inset-x-0 top-0 border-b border-border',
                    document && document.id === activeId
                      ? 'bg-primary-soft'
                      : 'hover:bg-surface-subtle',
                  )}
                >
                  {document && (
                    <DocumentCells
                      document={document}
                      isSelected={selected.has(document.id)}
                      onSelect={(isSelected) =>
                        onSelect(
                          isSelected
                            ? [...selected, document.id]
                            : [...selected].filter((id) => id !== document.id),
                        )
                      }
                      onOpenDetails={() => onOpenDetails(document.id)}
                      onReprocess={() => actions.reprocess([document.id])}
                      onRemove={() =>
                        actions.askToRemove({ documentIds: [document.id], name: document.name })
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface DocumentCellsProps {
  document: DocumentItem;
  isSelected: boolean;
  onSelect: (isSelected: boolean) => void;
  onOpenDetails: () => void;
  onReprocess: () => void;
  onRemove: () => void;
}

function DocumentCells(props: DocumentCellsProps) {
  const { id, name, folderPath, type, modifiedAt, versionNumber } = props.document;
  const { navigate } = useNavigation();
  const open = () => navigate({ area: 'document', documentId: id });
  return (
    <>
      <span role="cell">
        <input
          type="checkbox"
          aria-label={`Select ${name}`}
          className="block accent-primary"
          checked={props.isSelected}
          onChange={(event) => props.onSelect(event.target.checked)}
        />
      </span>
      <span role="cell" className="flex min-w-0 items-baseline gap-2">
        <button
          type="button"
          title={name}
          onClick={props.onOpenDetails}
          onDoubleClick={versionNumber === 0 ? undefined : open}
          className="max-w-full shrink-0 truncate rounded-sm text-left font-medium hover:underline"
        >
          {name}
        </button>
        <span className="truncate text-text-muted" title={folderPath}>
          {folderPath.split('/').at(-1)}
        </span>
      </span>
      <span role="cell" className="truncate">
        <DocumentStatusLabel document={props.document} />
      </span>
      <span role="cell" className={classNames(wideOnly, 'truncate text-text-muted')}>
        {typeNames[type]}
      </span>
      <span role="cell" className={classNames(wideOnly, 'truncate text-text-muted tabular-nums')}>
        {formatDate(modifiedAt)}
      </span>
      <span role="cell">
        <Menu
          items={[
            { label: 'Open', onSelect: open, disabled: versionNumber === 0 },
            { label: 'Show details', onSelect: props.onOpenDetails },
            { label: 'Process again', onSelect: props.onReprocess },
            { label: 'Remove', danger: true, onSelect: props.onRemove },
          ]}
        >
          <IconButton label={`Actions for ${name}`}>
            <MoreHorizontal size={16} />
          </IconButton>
        </Menu>
      </span>
    </>
  );
}
