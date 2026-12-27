import type { DocumentItem } from '@shared/domain/library';
import { statusNames } from './document-names';

export function DocumentStatusLabel({ document }: { document: DocumentItem }) {
  const { status, error } = document;
  if (status === 'failed' && error) {
    return (
      <span className="text-danger" title={error.message}>
        {error.message}
      </span>
    );
  }
  return (
    <span className={status === 'ready' ? 'text-success' : 'text-text-muted'}>
      {statusNames[status]}
    </span>
  );
}
