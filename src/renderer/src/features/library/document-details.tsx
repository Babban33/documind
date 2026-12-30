import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DocumentDetails as Details } from '@shared/domain/library';
import { useNavigation } from '../../app/navigation';
import { Button, IconButton } from '../../components/button';
import { ErrorState } from '../../components/states';
import { formatDateAndTime, formatNumber, formatSize } from '../../lib/format';
import { RelatedDocuments } from '../insights/related-documents';
import type { DocumentActions } from './document-actions';
import { statusNames, typeNames } from './document-names';
import { useDocument } from './library-queries';

interface DocumentDetailsProps {
  documentId: number;
  actions: DocumentActions;
  onClose: () => void;
}

export function DocumentDetails({ documentId, actions, onClose }: DocumentDetailsProps) {
  const { navigate } = useNavigation();
  const { data: document, error } = useDocument(documentId);

  return (
    <aside
      aria-label="Document details"
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto rounded-tl-lg border-t border-l border-border bg-surface px-4 py-4"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 pt-1 font-semibold break-words">{document?.name}</h2>
        <IconButton label="Close details" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      {error && <ErrorState error={error} />}
      {document && (
        <>
          {document.error && (
            <p className="rounded-lg bg-danger-soft px-3 py-2">
              {document.error.message} {document.error.action}
            </p>
          )}
          {document.sourceMissing && (
            <p className="rounded-lg bg-surface-subtle px-3 py-2">
              The original file is no longer in its folder. DocuMind still has its own copy.
            </p>
          )}
          <dl className="flex flex-col gap-2.5">
            {describe(document).map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            {document.versionNumber > 0 && (
              <Button
                variant="primary"
                onClick={() => navigate({ area: 'document', documentId: document.id })}
              >
                Open
              </Button>
            )}
            {document.versionNumber > 0 && (
              <Button
                onClick={() =>
                  navigate({ area: 'chat', scope: { folders: [], documents: [document] } })
                }
              >
                Ask about it
              </Button>
            )}
            {document.versionNumber > 0 && (
              <Button
                onClick={() =>
                  navigate({ area: 'summary', scope: 'document', targetId: document.id })
                }
              >
                Summary
              </Button>
            )}
            {document.versionNumber > 0 && (
              <Button
                onClick={() =>
                  navigate({ area: 'explore', tab: 'values', documentId: document.id })
                }
              >
                Names and values
              </Button>
            )}
            <Button onClick={() => actions.reprocess([document.id])}>Process again</Button>
            <Button
              variant="danger"
              onClick={() =>
                actions.askToRemove({ documentIds: [document.id], name: document.name })
              }
            >
              Remove
            </Button>
          </div>
          <RelatedDocuments documentId={document.id} />
        </>
      )}
    </aside>
  );
}

function describe(document: Details): [string, ReactNode][] {
  const isWorkbook = document.type === 'xlsx' || document.type === 'xls';
  const rows: [string, ReactNode][] = [
    ['Status', statusNames[document.status]],
    ['Type', typeNames[document.type]],
    ['Size', formatSize(document.size)],
  ];
  if (document.unitCount !== null) {
    rows.push([isWorkbook ? 'Sheets' : 'Pages', formatNumber(document.unitCount)]);
  }
  if (document.characterCount !== null) {
    rows.push(['Characters', formatNumber(document.characterCount)]);
  }
  if (document.tableCount > 0) rows.push(['Tables', formatNumber(document.tableCount)]);
  if (document.ocrConfidence !== null) {
    rows.push(['Certainty of recognised text', `${Math.round(document.ocrConfidence)}%`]);
  }
  rows.push(
    ['Changed', formatDateAndTime(document.modifiedAt)],
    ['Added', formatDateAndTime(document.addedAt)],
  );
  if (document.versionNumber > 0) rows.push(['Version', formatNumber(document.versionNumber)]);
  rows.push(['Original file', document.sourcePath]);
  return rows;
}
