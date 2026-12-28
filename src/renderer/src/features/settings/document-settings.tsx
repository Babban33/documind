import { useState } from 'react';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { ActionField, Field, Select } from '../../components/field';
import { ErrorState } from '../../components/states';
import { request } from '../../lib/api';
import { useDocuments, useLibraryAction } from '../library/library-queries';
import { RecognitionLanguages } from './recognition-languages';
import type { SettingsPartProps } from './settings-page';

/** How documents are read and prepared for search. */
export function DocumentSettings({ settings, onChange }: SettingsPartProps) {
  const [isAsking, setAsking] = useState(false);
  const { total = 0 } = useDocuments({}, 0, 0);
  const reprocess = useLibraryAction(async () =>
    request('documents.reprocess', { documentIds: await request('documents.ids', { filter: {} }) }),
  );
  return (
    <>
      <Field
        label="Documents read at the same time"
        hint="More documents at once need more memory and leave less speed for other work."
      >
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.processingConcurrency}
            onChange={(event) => onChange({ processingConcurrency: Number(event.target.value) })}
          >
            {[1, 2, 3, 4].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Watch new folders for changes"
        hint="Applies to folders that you add from now on. You can change it for each folder in the library. DocuMind also looks for changes in all folders when it starts."
      >
        {(attributes) => (
          <input
            {...attributes}
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={settings.watchNewFolders}
            onChange={(event) => onChange({ watchNewFolders: event.target.checked })}
          />
        )}
      </Field>
      <RecognitionLanguages selected={settings.ocrLanguages} onChange={onChange} />
      <ActionField
        title="Read all documents again"
        action={
          <Button disabled={total === 0 || reprocess.isPending} onClick={() => setAsking(true)}>
            Read all again
          </Button>
        }
      >
        Useful after you add a recognition language. Until a document is ready again, answers use
        its old text.
      </ActionField>
      {reprocess.isSuccess && (
        <p role="status" className="py-3">
          The documents are being read again. You can follow the progress on the left.
        </p>
      )}
      {reprocess.error && <ErrorState error={reprocess.error} />}
      {isAsking && (
        <ConfirmDialog
          title="Read all documents again?"
          action="Read again"
          onConfirm={() => reprocess.mutate(undefined)}
          onClose={() => setAsking(false)}
        >
          This can take a long time in a large library, above all for scanned pages. Your documents
          and conversations stay as they are.
        </ConfirmDialog>
      )}
    </>
  );
}
