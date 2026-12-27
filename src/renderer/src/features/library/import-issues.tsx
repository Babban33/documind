import { useState } from 'react';
import { Button } from '../../components/button';
import { Dialog } from '../../components/dialog';
import { request } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useActivity, useImportIssues, useLibraryAction } from './library-queries';

/** Tells the user which files were not added, and why. */
export function ImportIssues() {
  const [isOpen, setOpen] = useState(false);
  const total = useActivity().data?.issues ?? 0;
  if (total === 0) return null;

  return (
    <>
      <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-subtle px-4 py-2.5">
        <p>
          {total === 1 ? '1 file was not added.' : `${formatNumber(total)} files were not added.`}
        </p>
        <Button onClick={() => setOpen(true)}>Show reasons</Button>
      </div>
      {isOpen && <IssuesDialog total={total} onClose={() => setOpen(false)} />}
    </>
  );
}

function IssuesDialog({ total, onClose }: { total: number; onClose: () => void }) {
  const { data: issues = [] } = useImportIssues();
  const clear = useLibraryAction(() => request('import.clearIssues', {}));
  return (
    <Dialog
      title="Files that were not added"
      onClose={onClose}
      footer={
        <Button onClick={() => clear.mutate(undefined, { onSuccess: onClose })}>Clear list</Button>
      }
    >
      <ul className="max-h-96 divide-y divide-border overflow-y-auto" tabIndex={0}>
        {issues.map(({ id, name, location, error, relatedName }) => (
          <li key={id} className="py-2.5">
            <p className="font-medium break-words">{name}</p>
            <p>
              {error.message}
              {relatedName !== null && ` It is stored as ${relatedName}.`} {error.action}
            </p>
            <p className="break-words text-text-muted">{location}</p>
          </li>
        ))}
      </ul>
      {issues.length < total && (
        <p className="pt-2 text-text-muted">
          Showing the latest {formatNumber(issues.length)} of {formatNumber(total)}.
        </p>
      )}
    </Dialog>
  );
}
