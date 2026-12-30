import type { DocumentName, SharedText } from '@shared/domain/insights';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { ErrorState, LoadingState } from '../../components/states';
import { formatCount } from '../../lib/format';
import { useSharedTexts } from './insight-queries';

const nearlyAll = 0.9;

/** Says how much of two documents is the same, seen from the first one. */
export function describeShare(share: number, otherShare: number): string {
  if (share >= nearlyAll && otherShare >= nearlyAll) return 'Almost the same text';
  if (share >= nearlyAll) return 'The other document contains this text';
  if (otherShare >= nearlyAll) return 'Contains the text of the other document';
  return `${Math.max(1, Math.round(share * 100))}% of the text is the same`;
}

export function DocumentLink({ document }: { document: DocumentName }) {
  const { navigate } = useNavigation();
  return (
    <span className="min-w-0">
      <button
        type="button"
        onClick={() => navigate({ area: 'document', documentId: document.id })}
        className="max-w-full text-left font-medium break-words underline-offset-2 hover:underline"
      >
        {document.name}
      </button>
      {document.folderPath && (
        <span className="text-text-muted break-words"> in {document.folderPath}</span>
      )}
    </span>
  );
}

function describePair({ first, second, firstShare, secondShare, words }: SharedText): string {
  const count = formatCount(words, 'word');
  if (firstShare >= nearlyAll && secondShare >= nearlyAll) return 'Almost the same text';
  if (firstShare >= nearlyAll) return `${second.name} contains the text of ${first.name}`;
  if (secondShare >= nearlyAll) return `${first.name} contains the text of ${second.name}`;
  return `${count} in common`;
}

/** Pairs of documents, each with a way to see their common text. */
export function SharedTextList({ pairs }: { pairs: SharedText[] }) {
  const { navigate } = useNavigation();
  return (
    <ul className="rounded-lg border border-border bg-surface">
      {pairs.map((pair) => (
        <li
          key={`${pair.first.id} ${pair.second.id}`}
          className="flex items-center justify-between gap-6 border-b border-border px-4 py-3 last:border-0"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <DocumentLink document={pair.first} />
            <DocumentLink document={pair.second} />
            <p className="text-text-muted">{describePair(pair)}</p>
          </div>
          <Button
            aria-label={`Show text that ${pair.first.name} and ${pair.second.name} have in common`}
            onClick={() =>
              navigate({ area: 'passages', firstId: pair.first.id, secondId: pair.second.id })
            }
          >
            Show text
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function SharedTexts({ documentId }: { documentId: number | undefined }) {
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useSharedTexts(documentId);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState />;
  const pairs = data.pages.flatMap(({ items }) => items);
  if (pairs.length === 0) {
    return (
      <p className="max-w-prose text-text-muted">
        {documentId === undefined ? 'No two documents share' : 'This document does not share'} a
        longer piece of text word for word{documentId === undefined ? '' : ' with another one'}.
        Exact copies of a file are not added a second time, so they are not listed here.
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="max-w-prose text-text-muted">
        These documents share text word for word. They can be versions of the same document, or use
        the same passages.
      </p>
      <div className="w-full">
        <SharedTextList pairs={pairs} />
      </div>
      {hasNextPage && (
        <Button onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
          Show more
        </Button>
      )}
    </div>
  );
}
