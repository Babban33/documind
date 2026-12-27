import { FilePlus, FolderPlus, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { DocumentFilter, FolderItem } from '@shared/domain/library';
import { useNavigation } from '../../app/navigation';
import { Button, IconButton } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { TextInput } from '../../components/field';
import { Menu } from '../../components/menu';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { useDocumentActions } from './document-actions';
import { DocumentDetails } from './document-details';
import { DocumentList } from './document-list';
import { StatusFilter, TypeFilter } from './document-filters';
import { DropArea } from './drop-area';
import { FolderTree } from './folder-tree';
import { ImportIssues } from './import-issues';
import { useDocuments, useFolders, useLibraryAction } from './library-queries';

export default function LibraryPage() {
  const { navigate } = useNavigation();
  const everything = useDocuments({}, 0, 0);
  const chooseFiles = useLibraryAction(() => request('import.chooseFiles', {}));
  const chooseFolder = useLibraryAction(() => request('import.chooseFolder', {}));
  const isChoosing = chooseFiles.isPending || chooseFolder.isPending;
  const chooseError = chooseFiles.error ?? chooseFolder.error;
  const folders = useFolders().data ?? [];
  const isEmpty = everything.total === 0 && folders.length === 0;
  const actions = (
    <>
      {!isEmpty && (
        <Button onClick={() => navigate({ area: 'summary', scope: 'collection', targetId: 0 })}>
          Summary
        </Button>
      )}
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
  const messages = (
    <>
      <ImportIssues />
      {chooseError && <ErrorState error={chooseError} />}
    </>
  );

  return (
    <DropArea>
      <Page title="Library" actions={actions} fill={!isEmpty}>
        {isEmpty ? (
          <>
            {messages}
            <EmptyState title="No documents yet">
              Add files or a folder, or drop them here. DocuMind reads PDF, Word, Excel, CSV, text,
              Markdown and image files. It keeps its own copy and never changes the originals.
            </EmptyState>
          </>
        ) : (
          <div className="flex h-full flex-col">
            <div className="flex flex-col gap-3 px-6 pt-4 empty:hidden">{messages}</div>
            {everything.total === undefined && !everything.error ? (
              <div className="px-6">
                <LoadingState />
              </div>
            ) : (
              <Browser folders={folders} />
            )}
          </div>
        )}
      </Page>
    </DropArea>
  );
}

/** Folders on the left, their documents in the middle and details on the right. */
function Browser({ folders }: { folders: FolderItem[] }) {
  const { route, navigate } = useNavigation();
  const [filter, setFilter] = useState<Omit<DocumentFilter, 'folderId'>>({});
  const [detailsId, setDetailsId] = useState<number>();
  // The folder can disappear while it is open.
  const folder =
    route.area === 'library' ? folders.find(({ id }) => id === route.folderId) : undefined;
  const listFilter = folder ? { ...filter, folderId: folder.id } : filter;

  // Documents that are not in the list any more must not be removed by accident.
  const filterKey = JSON.stringify(listFilter);
  const [selection, setSelection] = useState({ filterKey, ids: new Set<number>() });
  const select = (ids: Iterable<number>) => setSelection({ filterKey, ids: new Set(ids) });
  if (selection.filterKey !== filterKey) select([]);

  const actions = useDocumentActions((removed) => {
    select([...selection.ids].filter((id) => !removed.includes(id)));
    if (detailsId !== undefined && removed.includes(detailsId)) setDetailsId(undefined);
  });

  const openFolder = (folderId: number | undefined) =>
    navigate(folderId === undefined ? { area: 'library' } : { area: 'library', folderId });

  return (
    <div className="flex min-h-0 grow">
      {folders.length > 0 && (
        <div className="w-56 shrink-0 overflow-y-auto border-r border-border px-3 py-4">
          <FolderTree folders={folders} folderId={folder?.id} onSelect={openFolder} />
        </div>
      )}
      <div className="flex min-w-0 grow flex-col">
        <div className="flex flex-col gap-3 px-6 py-4">
          {folder && <FolderHeading folder={folder} onRemoved={() => openFolder(undefined)} />}
          <Filters filter={filter} onChange={setFilter} />
          {actions.error && <ErrorState error={actions.error} />}
        </div>
        {/* The details must not change the space above the list. Otherwise the first click of a
            double click would move the row away. */}
        <div className="flex min-h-0 grow">
          <div className="flex min-w-0 grow flex-col gap-3 px-6 pb-4">
            <DocumentList
              filter={listFilter}
              selected={selection.ids}
              onSelect={select}
              activeId={detailsId}
              onOpenDetails={setDetailsId}
              actions={actions}
            />
          </div>
          {detailsId !== undefined && (
            <DocumentDetails
              key={detailsId}
              documentId={detailsId}
              actions={actions}
              onClose={() => setDetailsId(undefined)}
            />
          )}
        </div>
      </div>
      {actions.dialog}
    </div>
  );
}

function FolderHeading({ folder, onRemoved }: { folder: FolderItem; onRemoved: () => void }) {
  const { navigate } = useNavigation();
  const [isRemoving, setRemoving] = useState(false);
  const folderId = folder.id;
  const scan = useLibraryAction(() => request('folders.scan', { folderId }));
  const watch = useLibraryAction((watched: boolean) =>
    request('folders.watch', { folderId, watched }),
  );
  const remove = useLibraryAction(() => request('folders.remove', { folderId }));
  const error = scan.error ?? watch.error ?? remove.error;
  return (
    <>
      <div className="flex items-center gap-1">
        <h2 className="truncate text-base font-semibold">{folder.name}</h2>
        <Menu
          items={[
            {
              label: 'Ask about this folder',
              onSelect: () =>
                navigate({ area: 'chat', scope: { folders: [folder], documents: [] } }),
            },
            {
              label: 'Summary',
              onSelect: () => navigate({ area: 'summary', scope: 'folder', targetId: folderId }),
            },
            { label: 'Look for changes now', onSelect: () => scan.mutate() },
            {
              label: folder.watched ? 'Stop watching for changes' : 'Watch for changes',
              onSelect: () => watch.mutate(!folder.watched),
            },
            { label: 'Remove folder', danger: true, onSelect: () => setRemoving(true) },
          ]}
        >
          <IconButton label={`Actions for folder ${folder.name}`}>
            <MoreHorizontal size={16} />
          </IconButton>
        </Menu>
        {folder.watched && <p className="text-text-muted">Watched for changes</p>}
      </div>
      {error && <ErrorState error={error} />}
      {isRemoving && (
        <ConfirmDialog
          title="Remove folder"
          action="Remove"
          onConfirm={() => remove.mutate(undefined, { onSuccess: onRemoved })}
          onClose={() => setRemoving(false)}
        >
          DocuMind deletes its copies of all documents in {folder.name} and in the folders inside
          it. The original files stay where they are.
        </ConfirmDialog>
      )}
    </>
  );
}

interface FiltersProps {
  filter: DocumentFilter;
  onChange: (filter: DocumentFilter) => void;
}

function Filters({ filter, onChange }: FiltersProps) {
  return (
    <div role="search" aria-label="Filter documents" className="flex flex-wrap gap-2">
      <TextInput
        type="search"
        aria-label="Name"
        placeholder="Filter by name"
        className="w-48"
        maxLength={200}
        value={filter.name ?? ''}
        onChange={(event) => onChange({ ...filter, name: event.target.value || undefined })}
      />
      <TypeFilter filter={filter} onChange={onChange} />
      <StatusFilter filter={filter} onChange={onChange} />
    </div>
  );
}
