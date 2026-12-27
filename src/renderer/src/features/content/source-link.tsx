import type { Source } from '@shared/domain/source';
import { describeLocation } from '@shared/domain/source';
import { useNavigation } from '../../app/navigation';

function useOpenSource({ documentId, versionNumber, location, excerpt }: Source) {
  const { navigate } = useNavigation();
  return () =>
    navigate({ area: 'document', documentId, versionNumber, target: { location, excerpt } });
}

/** Names the document and place, and opens the passage. */
export function SourceLink({ source }: { source: Source }) {
  const open = useOpenSource(source);
  return (
    <button
      type="button"
      onClick={open}
      className="max-w-full text-left text-text-muted underline-offset-2 hover:text-text hover:underline"
    >
      <span className="font-medium text-text">{source.documentName}</span>{' '}
      <span>{describeLocation(source.location)}</span>
    </button>
  );
}

/** A small numbered mark that sits inside a sentence. */
export function CitationMark({ number, source }: { number: number; source: Source }) {
  const open = useOpenSource(source);
  const name = `Source ${number}: ${source.documentName}, ${describeLocation(source.location)}`;
  return (
    <button
      type="button"
      onClick={open}
      aria-label={name}
      title={name}
      className="mx-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded bg-evidence px-1 align-text-top text-xs font-semibold text-on-evidence hover:brightness-95"
    >
      {number}
    </button>
  );
}
