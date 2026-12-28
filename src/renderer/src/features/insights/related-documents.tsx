import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { ErrorState } from '../../components/states';
import { useRelatedDocuments } from './insight-queries';
import { describeShare, DocumentLink } from './shared-text';

/** Documents with the same text or subject. Shows nothing if there are none. */
export function RelatedDocuments({ documentId }: { documentId: number }) {
  const { navigate } = useNavigation();
  const { data, error } = useRelatedDocuments(documentId);
  if (error) return <ErrorState error={error} />;
  if (!data || data.length === 0) return null;
  return (
    <section aria-labelledby="related" className="flex flex-col gap-2 border-t border-border pt-4">
      <h3 id="related" className="font-semibold">
        Related documents
      </h3>
      <ul className="flex flex-col gap-3">
        {data.map(({ terms, share, otherShare, ...document }) => (
          <li key={document.id} className="flex flex-col items-start gap-0.5">
            <DocumentLink document={document} />
            {(share > 0 || otherShare > 0) && <p>{describeShare(share, otherShare)}</p>}
            {terms.length > 0 && <p className="text-text-muted">Both: {terms.join(', ')}</p>}
            <Button
              variant="quiet"
              className="-ml-3"
              aria-label={`Compare with ${document.name}`}
              onClick={() => navigate({ area: 'compare', documentIds: [documentId, document.id] })}
            >
              Compare
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
