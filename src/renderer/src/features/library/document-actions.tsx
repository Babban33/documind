import { type ReactNode, useState } from 'react';
import { ConfirmDialog } from '../../components/dialog';
import { request } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useLibraryAction } from './library-queries';

interface Removal {
  documentIds: number[];
  /** The name, if it is a single document. */
  name?: string;
}

export interface DocumentActions {
  reprocess: (documentIds: number[]) => void;
  askToRemove: (removal: Removal) => void;
  error: Error | null;
  dialog: ReactNode;
}

/** Actions for one or many documents. Show `dialog` somewhere on the page. */
export function useDocumentActions(onRemoved: (documentIds: number[]) => void): DocumentActions {
  const [removal, setRemoval] = useState<Removal>();
  const reprocess = useLibraryAction((documentIds: number[]) =>
    request('documents.reprocess', { documentIds }),
  );
  const remove = useLibraryAction((documentIds: number[]) =>
    request('documents.remove', { documentIds }),
  );
  const count = removal?.documentIds.length ?? 0;
  const isSingle = count === 1;

  return {
    reprocess: (documentIds) => reprocess.mutate(documentIds),
    askToRemove: setRemoval,
    error: remove.error ?? reprocess.error,
    dialog: removal && (
      <ConfirmDialog
        title={isSingle ? 'Remove document' : `Remove ${formatNumber(count)} documents`}
        action="Remove"
        onConfirm={() =>
          remove.mutate(removal.documentIds, { onSuccess: () => onRemoved(removal.documentIds) })
        }
        onClose={() => setRemoval(undefined)}
      >
        DocuMind deletes its copy of{' '}
        {isSingle
          ? `${removal.name ?? 'the document'} and everything it stored about it. The original file stays where it is.`
          : 'these documents and everything it stored about them. The original files stay where they are.'}
      </ConfirmDialog>
    ),
  };
}
