import { useState } from 'react';
import { type DocumentName, mostCompared } from '@shared/domain/insights';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { ErrorState, LoadingState } from '../../components/states';
import { formatCount } from '../../lib/format';
import { useTopics } from './insight-queries';
import { DocumentLink } from './shared-text';

const shownAtFirst = 8;

/** Groups of documents about the same subject. A person can choose some of them to compare. */
export function TopicList({ folderId }: { folderId: number | undefined }) {
  const { navigate } = useNavigation();
  const { data, error, refetch } = useTopics(folderId);
  const [chosen, setChosen] = useState<number[]>([]);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState label="Grouping documents" />;

  const { topics, others, waiting } = data;
  const known = new Set([...topics.flatMap((topic) => topic.documents), ...others].map(toId));
  const selected = chosen.filter((id) => known.has(id));
  const select = (id: number, isSelected: boolean) =>
    setChosen(isSelected ? [...selected, id] : selected.filter((other) => other !== id));
  const list = { selected, onSelect: select };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex min-h-8 items-center gap-4">
        <p className="text-text-muted">
          {waiting > 0
            ? `${formatCount(waiting, 'document')} still to be read. The groups can change.`
            : 'Documents that use the same distinctive words are in one group.'}
        </p>
        {selected.length > 0 && (
          <div className="ml-auto flex items-center gap-3">
            <p className="font-medium">{selected.length} selected</p>
            {selected.length > mostCompared && (
              <p className="text-text-muted">At most {mostCompared} can be compared.</p>
            )}
            <Button
              variant="primary"
              disabled={selected.length < 2 || selected.length > mostCompared}
              onClick={() => navigate({ area: 'compare', documentIds: selected })}
            >
              Compare
            </Button>
          </div>
        )}
      </div>
      {topics.length === 0 && waiting === 0 && (
        <p className="text-text-muted">No two documents here are about the same subject.</p>
      )}
      {topics.map(({ terms, documents }) => (
        <DocumentGroup
          key={documents.map(toId).join(' ')}
          title={capitalise(terms.join(', '))}
          documents={documents}
          {...list}
        />
      ))}
      {others.length > 0 && (
        <DocumentGroup
          title={topics.length > 0 ? 'Not similar to other documents' : 'All documents'}
          documents={others}
          {...list}
        />
      )}
    </div>
  );
}

const toId = ({ id }: DocumentName) => id;
const capitalise = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

interface DocumentGroupProps {
  title: string;
  documents: DocumentName[];
  selected: number[];
  onSelect: (documentId: number, isSelected: boolean) => void;
}

function DocumentGroup({ title, documents, selected, onSelect }: DocumentGroupProps) {
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? documents : documents.slice(0, shownAtFirst);
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="shrink-0 text-text-muted">{formatCount(documents.length, 'document')}</p>
      </div>
      <ul className="rounded-lg border border-border bg-surface">
        {shown.map((document) => (
          <li
            key={document.id}
            className="flex items-start gap-3 border-b border-border px-4 py-2 last:border-0"
          >
            <input
              type="checkbox"
              aria-label={`Select ${document.name}`}
              className="mt-1 accent-primary"
              checked={selected.includes(document.id)}
              onChange={(event) => onSelect(document.id, event.target.checked)}
            />
            <DocumentLink document={document} />
          </li>
        ))}
      </ul>
      {shown.length < documents.length && (
        <div>
          <Button variant="quiet" onClick={() => setShowsAll(true)}>
            Show all {formatCount(documents.length, 'document')}
          </Button>
        </div>
      )}
    </section>
  );
}
