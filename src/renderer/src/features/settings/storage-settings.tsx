import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { StorageUse } from '@shared/domain/storage';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { ActionField } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { type Column, Table } from '../../components/table';
import { request } from '../../lib/api';
import { formatNumber, formatSize } from '../../lib/format';
import { BackupSettings } from './backup-settings';
import { useStorage } from './settings-queries';

interface Row {
  name: string;
  size: number;
  count?: number;
}

const columns: Column<Row>[] = [
  { header: 'Contents', cell: ({ name }) => name },
  {
    header: 'Files',
    cell: ({ count }) => (count === undefined ? '' : formatNumber(count)),
    align: 'right',
  },
  { header: 'Size', cell: ({ size }) => formatSize(size), align: 'right' },
];

const toRows = (storage: StorageUse): Row[] => [
  { name: 'Copies of your documents', ...storage.documents },
  { name: 'Earlier versions of documents', ...storage.oldVersions },
  { name: 'Text, search data and conversations', size: storage.database },
  { name: 'Copied models', ...storage.models },
  { name: 'Recognition languages', ...storage.languages },
  { name: 'Copies from before updates', ...storage.updateCopies },
  { name: 'Library from before the last restore', ...storage.previous },
];

/** Shows what DocuMind keeps on this computer, and removes what is not needed. */
export function StorageSettings() {
  const queryClient = useQueryClient();
  const { data: storage, error, refetch } = useStorage();
  const refresh = { onSettled: () => queryClient.invalidateQueries({ queryKey: ['storage'] }) };
  const removeVersions = useMutation({
    mutationFn: () => request('storage.removeUnusedVersions', {}),
    ...refresh,
  });
  const removeCopies = useMutation({
    mutationFn: () => request('storage.removeUpdateCopies', {}),
    ...refresh,
  });
  const [asking, setAsking] = useState<'versions' | 'copies'>();
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!storage) return <LoadingState label="Measuring" />;

  const failure = removeVersions.error ?? removeCopies.error;
  const rows = toRows(storage);
  const total = rows.reduce((sum, { size }) => sum + size, 0);
  return (
    <>
      <div className="flex flex-col gap-3 py-3">
        <p>
          DocuMind uses {formatSize(total)}. {formatSize(storage.freeDisk)} are free on this disk.
        </p>
        <Table caption="Storage" columns={columns} rows={rows} rowKey={({ name }) => name} />
        <p className="text-text-muted">
          Everything is in the folder <span className="break-all text-text">{storage.folder}</span>.
          Models that you use where they are do not count.
        </p>
        {failure && <ErrorState error={failure} />}
      </div>
      <BackupSettings previous={storage.previous} />
      <ActionField
        title="Earlier versions"
        action={
          <Button
            disabled={storage.unusedVersions.count === 0 || removeVersions.isPending}
            onClick={() => setAsking('versions')}
          >
            Delete earlier versions
          </Button>
        }
      >
        {storage.unusedVersions.count === 0
          ? 'There are no earlier versions that can be deleted.'
          : `DocuMind keeps a version for each change of a document. ${formatNumber(storage.unusedVersions.count)} of them are not needed by any answer, summary or comparison. They use ${formatSize(storage.unusedVersions.size)}.`}
      </ActionField>
      <ActionField
        title="Copies from before updates"
        action={
          <Button
            disabled={storage.updateCopies.count === 0 || removeCopies.isPending}
            onClick={() => setAsking('copies')}
          >
            Delete copies
          </Button>
        }
      >
        Before an update changes your library, DocuMind copies its database and keeps the last three
        copies. They can contain documents that you removed since then.
      </ActionField>
      {asking === 'versions' && (
        <ConfirmDialog
          title="Delete earlier versions?"
          action="Delete"
          onConfirm={() => removeVersions.mutate()}
          onClose={() => setAsking(undefined)}
        >
          You can no longer open these versions. The last two versions of each document, and all
          versions that an answer refers to, are kept. Your original files are not changed.
        </ConfirmDialog>
      )}
      {asking === 'copies' && (
        <ConfirmDialog
          title="Delete the copies from before updates?"
          action="Delete"
          onConfirm={() => removeCopies.mutate()}
          onClose={() => setAsking(undefined)}
        >
          They are only useful if something went wrong with the last update.
        </ConfirmDialog>
      )}
    </>
  );
}
