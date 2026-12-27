import type { DocumentStatus } from '@shared/domain/documents';
import type { DocumentItem } from '@shared/domain/library';

const names: Record<DocumentStatus, string> = {
  selected: 'Waiting',
  imported: 'Stored',
  extracted: 'Text read',
  chunked: 'Keyword search ready',
  embedded: 'Finishing',
  ready: 'Ready',
  failed: 'Failed',
  cancelled: 'Stopped',
};

export function DocumentStatusLabel({ document }: { document: DocumentItem }) {
  const { status, error } = document;
  if (status === 'failed' && error) {
    return <span className="text-danger">{error.message}</span>;
  }
  return (
    <span className={status === 'ready' ? 'text-success' : 'text-text-muted'}>{names[status]}</span>
  );
}
