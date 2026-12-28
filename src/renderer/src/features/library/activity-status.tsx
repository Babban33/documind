import { X } from 'lucide-react';
import { IconButton } from '../../components/button';
import { ProgressBar } from '../../components/states';
import { formatNumber } from '../../lib/format';
import { request } from '../../lib/api';
import { useActivity, useLibraryAction } from './library-queries';

const stages: Record<string, string> = {
  scan: 'Looking for documents in',
  check: 'Looking for changed documents',
  import: 'Copying',
  extract: 'Reading',
  recognise: 'Recognising text in',
  chunk: 'Indexing',
  embed: 'Preparing search by meaning for',
  reindex: 'Preparing search by meaning',
  analyse: 'Finding values in',
  summarise: 'Summarising',
  names: 'Finding names in',
  compare: 'Comparing',
  backup: 'Making',
  cleanup: 'Tidying up',
};

/** Shows background work from every page. */
export function ActivityStatus() {
  const { data: activity } = useActivity();
  const cancel = useLibraryAction(() => request('activity.cancel', {}));
  const [current] = activity?.running ?? [];
  if (!activity || !current) return null;

  return (
    <section aria-label="Background work" className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <p className="min-w-0 truncate">
          {stages[current.kind] ?? 'Working'} {current.name}
        </p>
        <IconButton label="Stop all work" className="-mr-2 size-6" onClick={() => cancel.mutate()}>
          <X size={14} />
        </IconButton>
      </div>
      <ProgressBar value={current.progress} label="Progress of the current item" />
      {activity.waiting > 0 && <p>{formatNumber(activity.waiting)} waiting</p>}
    </section>
  );
}
