import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DocumentType } from '@shared/domain/documents';
import { describeLocation } from '@shared/domain/source';
import type { OpenedDocument } from '@shared/domain/viewer';
import { type SourceTarget, useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { Page } from '../../components/page';
import { ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { useLibraryAction } from '../library/library-queries';
import { PageViewer } from './page-viewer';
import { SheetViewer } from './sheet-viewer';
import { TextViewer } from './text-viewer';
import { useOpenedDocument } from './viewer-queries';

export interface ViewerProps {
  opened: OpenedDocument;
  target: SourceTarget | undefined;
}

const viewers: Record<DocumentType, (props: ViewerProps) => ReactNode> = {
  pdf: PageViewer,
  image: PageViewer,
  xlsx: SheetViewer,
  xls: SheetViewer,
  csv: SheetViewer,
  docx: TextViewer,
  txt: TextViewer,
  markdown: TextViewer,
};

export default function ViewerPage() {
  const { route, navigate, back } = useNavigation();
  if (route.area !== 'document') return null;
  const { documentId, versionNumber, target } = route;
  return (
    <DocumentViewer
      // Starts again at the top, or at the new passage.
      key={JSON.stringify(route)}
      documentId={documentId}
      versionNumber={versionNumber}
      target={target}
      onBack={back}
      onShowLatest={() => navigate({ area: 'document', documentId })}
    />
  );
}

interface DocumentViewerProps {
  documentId: number;
  versionNumber: number | undefined;
  target: SourceTarget | undefined;
  onBack: (() => void) | undefined;
  onShowLatest: () => void;
}

function DocumentViewer(props: DocumentViewerProps) {
  const { documentId, versionNumber, target } = props;
  const { data: opened, error } = useOpenedDocument(documentId, versionNumber, target?.location);
  const openExternally = useLibraryAction((shownVersion: number) =>
    request('viewer.openExternally', { documentId, versionNumber: shownVersion }),
  );
  const Viewer = opened && viewers[opened.document.type];

  return (
    <Page
      title={opened?.document.name ?? 'Document'}
      onBack={props.onBack}
      fill
      actions={
        opened && (
          <Button
            onClick={() => openExternally.mutate(opened.versionNumber)}
            disabled={openExternally.isPending}
            title="Opens a temporary copy. Changes to it do not reach your library."
          >
            <ExternalLink size={16} aria-hidden />
            Open a copy
          </Button>
        )
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex flex-col gap-3 px-6 py-3 empty:hidden">
          {(error ?? openExternally.error) && <ErrorState error={error ?? openExternally.error} />}
          {target && (
            <p>
              <span className="text-text-muted">Showing </span>
              {describeLocation(target.location)}
            </p>
          )}
          {opened?.isOutdated && (
            <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-subtle px-4 py-2.5">
              <p>This is version {opened.versionNumber}. The document has changed since then.</p>
              <Button onClick={props.onShowLatest}>Show the latest version</Button>
            </div>
          )}
        </div>
        {!opened && !error && (
          <div className="px-6">
            <LoadingState />
          </div>
        )}
        {opened && Viewer && <Viewer opened={opened} target={target} />}
      </div>
    </Page>
  );
}
