import type { Source } from '@shared/domain/source';
import { describeLocation } from '@shared/domain/source';
import { useNavigation } from '../../app/navigation';

/** Returns nothing if the document was removed. */
function useOpenSource({ documentId, versionNumber, location, excerpt }: Source) {
  const { navigate } = useNavigation();
  if (documentId === null) return undefined;
  return () =>
    navigate({ area: 'document', documentId, versionNumber, target: { location, excerpt } });
}

/** Names the document and place, and opens the passage. */
export function SourceLink({ source }: { source: Source }) {
  const open = useOpenSource(source);
  const name = (
    <>
      <span className="font-medium text-text">{source.documentName}</span>{' '}
      <span>
        {describeLocation(source.location)}
        {source.folderPath && ` in ${source.folderPath}`}
      </span>
    </>
  );
  if (!open) return <p className="text-text-muted">{name} (removed from the library)</p>;
  return (
    <button
      type="button"
      onClick={open}
      className="max-w-full text-left text-text-muted underline-offset-2 hover:text-text hover:underline"
    >
      {name}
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
      disabled={!open}
      aria-label={name}
      title={name}
      className="mx-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded bg-evidence px-1 align-text-top text-xs font-semibold text-on-evidence enabled:hover:brightness-95"
    >
      {number}
    </button>
  );
}
