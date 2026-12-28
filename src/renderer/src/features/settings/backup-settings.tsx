import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { BackupDetails, BackupState } from '@shared/domain/backup';
import type { StoredPart } from '@shared/domain/storage';
import { Button } from '../../components/button';
import { ConfirmDialog, Dialog } from '../../components/dialog';
import { ActionField } from '../../components/field';
import { ErrorState, ProgressBar } from '../../components/states';
import { onEvent, request, RequestError } from '../../lib/api';
import { formatCount, formatDateAndTime, formatSize } from '../../lib/format';

/** Copies the library to another place, and brings it back from there. */
export function BackupSettings({ previous }: { previous: StoredPart }) {
  const queryClient = useQueryClient();
  const { data: backup } = useQuery({
    queryKey: ['library', 'backup'],
    queryFn: () => request('backup.get', {}),
  });
  const create = useMutation({
    mutationFn: () => request('backup.create', {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['library', 'backup'] }),
  });
  const cancel = useMutation({ mutationFn: () => request('backup.cancel', {}) });
  const [chosen, setChosen] = useState<BackupDetails | null>(null);
  const choose = useMutation({
    mutationFn: () => request('restore.choose', {}),
    onSuccess: setChosen,
  });
  const restore = useMutation({ mutationFn: () => request('restore.start', {}) });
  const goBack = useMutation({ mutationFn: () => request('restore.goBack', {}) });
  const removePrevious = useMutation({
    mutationFn: () => request('storage.removePrevious', {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['storage'] }),
  });
  const [asking, setAsking] = useState<'back' | 'remove'>();

  const isBackingUp = typeof backup?.progress === 'number';
  const isReplacing = restore.isPending || goBack.isPending;
  const restoreError = choose.error ?? restore.error ?? goBack.error ?? removePrevious.error;
  return (
    <>
      <div>
        <ActionField
          title="Backup"
          action={
            isBackingUp ? (
              <Button disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                Stop backup
              </Button>
            ) : (
              <Button disabled={create.isPending} onClick={() => create.mutate()}>
                Back up now
              </Button>
            )
          }
        >
          Copies your documents, conversations and settings to a folder that you choose, best on
          another drive. Models are not included. The backup is not encrypted, so keep it in a safe
          place.
        </ActionField>
        <BackupResult backup={backup} error={create.error} />
      </div>
      <ActionField
        title="Restore"
        action={
          <Button disabled={choose.isPending || isBackingUp} onClick={() => choose.mutate()}>
            Restore a backup
          </Button>
        }
      >
        Replaces everything in DocuMind with a backup. The whole backup is checked first.
      </ActionField>
      {restoreError && <ErrorState error={restoreError} />}
      {previous.count > 0 && (
        <ActionField
          title="Library from before the last restore"
          action={
            <div className="flex shrink-0 gap-2">
              <Button disabled={isBackingUp} onClick={() => setAsking('back')}>
                Go back to it
              </Button>
              <Button disabled={removePrevious.isPending} onClick={() => setAsking('remove')}>
                Delete it
              </Button>
            </div>
          }
        >
          DocuMind kept the library that the last restore replaced. It uses{' '}
          {formatSize(previous.size)}.
        </ActionField>
      )}

      {chosen && (
        <ConfirmDialog
          title="Restore this backup?"
          action="Restore"
          onConfirm={() => restore.mutate()}
          onClose={() => setChosen(null)}
        >
          <p>
            The backup of {formatDateAndTime(chosen.createdAt)} contains{' '}
            {formatCount(chosen.documentCount, 'document')} and uses {formatSize(chosen.size)}. It
            replaces the documents, conversations and settings that are in DocuMind now. Your models
            stay.
          </p>
          <p className="mt-2">
            DocuMind keeps the replaced library, so that you can go back to it.
            {previous.count > 0 && ' The library from before the last restore is deleted.'}
          </p>
        </ConfirmDialog>
      )}
      {asking === 'back' && (
        <ConfirmDialog
          title="Go back to the library from before the last restore?"
          action="Go back"
          onConfirm={() => goBack.mutate()}
          onClose={() => setAsking(undefined)}
        >
          It replaces what is in DocuMind now, which is kept so that you can change back again.
        </ConfirmDialog>
      )}
      {asking === 'remove' && (
        <ConfirmDialog
          title="Delete the library from before the last restore?"
          action="Delete"
          onConfirm={() => removePrevious.mutate()}
          onClose={() => setAsking(undefined)}
        >
          You cannot get it back. The library that is in DocuMind now stays.
        </ConfirmDialog>
      )}
      {isReplacing && <RestoreProgress />}
    </>
  );
}

function BackupResult({ backup, error }: { backup: BackupState | undefined; error: unknown }) {
  if (!backup) return error ? <ErrorState error={error} /> : null;
  const { progress, last } = backup;
  const failure = error ?? (backup.error && new RequestError(backup.error));
  return (
    <div className="flex flex-col gap-2 pb-3">
      {progress !== null ? (
        <ProgressBar value={progress} label="Progress of the backup" />
      ) : (
        failure && <ErrorState error={failure} />
      )}
      {last ? (
        <p role="status">
          Last backup: {formatDateAndTime(last.createdAt)}, in{' '}
          <span className="break-all">{last.folder}</span>
        </p>
      ) : (
        progress === null && <p>There is no backup yet.</p>
      )}
      {last && last.missing > 0 && (
        <p>
          {formatCount(last.missing, 'stored file')} could not be copied, because they are damaged
          or missing. Their text is in the backup. Add the original files again.
        </p>
      )}
    </div>
  );
}

/** Covers the page, because nothing in it can be used until the window loads again. */
function RestoreProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => onEvent('restore.progress', ({ value }) => setProgress(value)), []);
  const cancel = useMutation({ mutationFn: () => request('restore.cancel', {}) });
  return (
    <Dialog
      title="Restoring"
      onClose={() => cancel.mutate()}
      footer={
        <Button disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          Cancel
        </Button>
      }
    >
      <p className="mb-3">
        DocuMind copies and checks the library. Your current library stays in use until everything
        is checked.
      </p>
      <ProgressBar value={progress} label="Progress of the restore" />
    </Dialog>
  );
}
