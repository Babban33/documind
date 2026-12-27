import { FilePlus, FolderPlus, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { DocumentItem } from '@shared/domain/library';
import { Button, IconButton } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { Menu } from '../../components/menu';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState } from '../../components/states';
import { Table } from '../../components/table';
import { request } from '../../lib/api';
import { DocumentStatusLabel } from './document-status';
import { DropArea } from './drop-area';
import { ImportIssues } from './import-issues';
import { useDocuments, useLibraryAction } from './library-queries';

export default function LibraryPage() {
  const { data, error, refetch } = useDocuments({}, 0, 200);
  const chooseFiles = useLibraryAction(() => request('import.chooseFiles', {}));
  const chooseFolder = useLibraryAction(() => request('import.chooseFolder', {}));
  const isChoosing = chooseFiles.isPending || chooseFolder.isPending;
  const chooseError = chooseFiles.error ?? chooseFolder.error;
  const actions = (
    <>
      <Button onClick={() => chooseFolder.mutate()} disabled={isChoosing}>
        <FolderPlus size={16} aria-hidden />
        Add folder
      </Button>
      <Button variant="primary" onClick={() => chooseFiles.mutate()} disabled={isChoosing}>
        <FilePlus size={16} aria-hidden />
        Add files
      </Button>
    </>
  );

  return (
    <DropArea>
      <Page title="Library" actions={actions}>
        <div className="flex flex-col gap-4">
          <ImportIssues />
          {chooseError && <ErrorState error={chooseError} />}
          {error && <ErrorState error={error} onRetry={() => void refetch()} />}
          {!data && !error && <LoadingState />}
          {data?.total === 0 && (
            <EmptyState title="No documents yet">
              Add files or a folder, or drop them here. DocuMind reads PDF, Word, Excel, CSV, text,
              Markdown and image files. It keeps its own copy and never changes the originals.
            </EmptyState>
          )}
          {data && data.total > 0 && <DocumentTable documents={data.items} />}
        </div>
      </Page>
    </DropArea>
  );
}

function DocumentTable({ documents }: { documents: DocumentItem[] }) {
  const [removing, setRemoving] = useState<DocumentItem>();
  const remove = useLibraryAction((documentIds: number[]) =>
    request('documents.remove', { documentIds }),
  );
  const reprocess = useLibraryAction((documentIds: number[]) =>
    request('documents.reprocess', { documentIds }),
  );

  return (
    <>
      <Table
        caption="Documents"
        rows={documents}
        rowKey={({ id }) => id}
        columns={[
          { header: 'Name', cell: ({ name }) => <span className="font-medium">{name}</span> },
          { header: 'Status', cell: (document) => <DocumentStatusLabel document={document} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (document) => (
              <Menu
                items={[
                  { label: 'Process again', onSelect: () => reprocess.mutate([document.id]) },
                  { label: 'Remove', danger: true, onSelect: () => setRemoving(document) },
                ]}
              >
                <IconButton label={`Actions for ${document.name}`}>
                  <MoreHorizontal size={16} />
                </IconButton>
              </Menu>
            ),
          },
        ]}
      />
      {removing && (
        <ConfirmDialog
          title="Remove document"
          action="Remove"
          onConfirm={() => remove.mutate([removing.id])}
          onClose={() => setRemoving(undefined)}
        >
          DocuMind deletes its copy of {removing.name} and everything it stored about it. The
          original file stays where it is.
        </ConfirmDialog>
      )}
    </>
  );
}
