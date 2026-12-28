import { X } from 'lucide-react';
import { type ExploreView, type Route, useNavigation } from '../../app/navigation';
import { keepScrollPosition } from '../../app/scroll-position';
import { Button, IconButton } from '../../components/button';
import { Page } from '../../components/page';
import { EmptyState, ErrorState } from '../../components/states';
import { Tabs } from '../../components/tabs';
import { FolderFilter } from '../library/document-filters';
import { useDocument, useDocuments } from '../library/library-queries';
import { SharedTexts } from './shared-text';
import { TopicList } from './topic-list';
import { ValueList } from './value-list';

const tabs = ['topics', 'values', 'shared'] as const;

/** Shows what documents have in common. Only names need a language model. */
export default function ExplorePage() {
  const { route, navigate, replace } = useNavigation();
  const { total } = useDocuments({}, 0, 0);
  if (route.area !== 'explore') return null;
  if (total === 0) {
    return (
      <Page title="Explore">
        <EmptyState
          title="Nothing to explore yet"
          action={
            <Button variant="primary" onClick={() => navigate({ area: 'library' })}>
              Open the library
            </Button>
          }
        >
          Add documents to see which of them belong together, which share the same text, and which
          names, dates and amounts they contain.
        </EmptyState>
      </Page>
    );
  }

  const { documentId, folderId, tab = 'topics' } = route;
  const change = (changes: ExploreView) => {
    const next: Route = { ...route, ...changes };
    keepScrollPosition(route, next);
    replace(next);
  };
  const ofDocument = documentId !== undefined && (
    <OneDocument
      documentId={documentId}
      onClose={() => change({ documentId: undefined, opened: undefined })}
    />
  );
  return (
    <Page title="Explore">
      <div className="max-w-5xl">
        <Tabs
          label="What to explore"
          selected={{
            id: tab,
            onChange: (id) => change({ tab: tabs.find((known) => known === id) ?? 'topics' }),
          }}
          tabs={[
            {
              id: 'topics',
              label: 'Topics',
              content: (
                <div className="flex flex-col items-start gap-4 *:w-full">
                  <div className="empty:hidden">
                    <FolderFilter
                      filter={{ folderId }}
                      onChange={(filter) => change({ folderId: filter.folderId })}
                    />
                  </div>
                  <TopicList folderId={folderId} />
                </div>
              ),
            },
            {
              id: 'values',
              label: 'Names and values',
              content: (
                <div className="flex flex-col gap-4">
                  {ofDocument}
                  <ValueList view={route} onChange={change} />
                </div>
              ),
            },
            {
              id: 'shared',
              label: 'Shared text',
              content: (
                <div className="flex flex-col gap-4">
                  {ofDocument}
                  <SharedTexts documentId={documentId} />
                </div>
              ),
            },
          ]}
        />
      </div>
    </Page>
  );
}

/** Says that only one document is shown, and lets the person go back to all of them. */
function OneDocument({ documentId, onClose }: { documentId: number; onClose: () => void }) {
  const { data, error } = useDocument(documentId);
  if (error) return <ErrorState error={error} onRetry={onClose} />;
  if (!data) return null;
  return (
    <p className="flex items-center gap-1">
      <span className="text-text-muted">Only from</span>
      <span className="truncate font-medium">{data.name}</span>
      <IconButton label="Show all documents" onClick={onClose}>
        <X size={16} />
      </IconButton>
    </p>
  );
}
