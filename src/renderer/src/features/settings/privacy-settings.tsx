import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import type { Output } from '@shared/ipc/contract';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { ActionField, Field } from '../../components/field';
import { ErrorState } from '../../components/states';
import { request } from '../../lib/api';
import type { SettingsPartProps } from './settings-page';

type NetworkCheck = Output<'privacy.check'>;

const processes: Record<keyof NetworkCheck, string> = {
  main: 'Application window',
  core: 'Library and search',
  parser: 'Reading of documents',
  ai: 'Models',
};

export function PrivacySettings({ settings, onChange }: SettingsPartProps) {
  const queryClient = useQueryClient();
  const [isAsking, setAsking] = useState(false);
  const check = useMutation({ mutationFn: () => request('privacy.check', {}) });
  const removeAll = useMutation({
    mutationFn: () => request('chat.removeAll', {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['chat'] }),
  });
  return (
    <>
      <section aria-label="Network" className="flex flex-col gap-3 py-3">
        <div className="flex items-start justify-between gap-8">
          <div className="max-w-prose">
            <h2 className="font-medium">No network connections</h2>
            <p className="text-text-muted">
              DocuMind blocks every connection that one of its parts tries to open. It sends no
              usage data and never looks for updates. The test tries to connect from each part, only
              to this computer, and reports whether that was refused.
            </p>
          </div>
          <Button onClick={() => check.mutate()} disabled={check.isPending}>
            {check.isPending ? 'Testing' : 'Test now'}
          </Button>
        </div>
        {check.error && <ErrorState error={check.error} />}
        {check.data && (
          <div role="status">
            <ul className="flex flex-col gap-1">
              {(Object.keys(processes) as (keyof NetworkCheck)[]).map((name) => (
                <li key={name} className="flex items-center gap-2">
                  {check.data[name] ? (
                    <CircleCheck size={16} className="text-success" aria-hidden />
                  ) : (
                    <CircleAlert size={16} className="text-danger" aria-hidden />
                  )}
                  {processes[name]}:{' '}
                  {check.data[name] ? 'connection refused' : 'connection possible'}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <Field
        label="Remember searches"
        hint="Keeps your last ten searches on this computer. If you turn this off, they are deleted."
      >
        {(attributes) => (
          <input
            {...attributes}
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={settings.keepSearchHistory}
            onChange={(event) => onChange({ keepSearchHistory: event.target.checked })}
          />
        )}
      </Field>
      <ActionField
        title="Conversations"
        action={
          <Button variant="danger" disabled={removeAll.isPending} onClick={() => setAsking(true)}>
            Delete all conversations
          </Button>
        }
      >
        Deletes all questions and answers. Your documents stay.
      </ActionField>
      {removeAll.isSuccess && (
        <p role="status" className="py-3">
          All conversations were deleted.
        </p>
      )}
      {removeAll.error && <ErrorState error={removeAll.error} />}
      <p className="py-3 text-text-muted">
        Your library is not encrypted. Other people who can use your account on this computer, or
        read its disk, can read it. Use the disk encryption of your system to protect it.
      </p>
      {isAsking && (
        <ConfirmDialog
          title="Delete all conversations?"
          action="Delete"
          onConfirm={() => removeAll.mutate()}
          onClose={() => setAsking(false)}
        >
          You cannot get them back.
        </ConfirmDialog>
      )}
    </>
  );
}
