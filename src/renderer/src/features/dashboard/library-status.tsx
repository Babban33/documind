import type { Overview } from '@shared/domain/overview';
import { type Route, useNavigation } from '../../app/navigation';
import { classNames } from '../../lib/class-names';
import { formatCount, formatNumber } from '../../lib/format';

/** Says how much is in the library, and how much of it can be used now. */
export function LibraryStatus({ overview }: { overview: Overview }) {
  const { navigate } = useNavigation();
  const { documents, folders, pages } = overview;
  const { total, ready, processing, failed, missing } = documents;
  const states: { name: string; count: number; color: string; status: LibraryStatusFilter }[] = [
    { name: 'ready', count: ready, color: 'bg-success', status: 'ready' },
    { name: 'in progress', count: processing, color: 'bg-primary', status: 'processing' },
    { name: 'failed', count: failed, color: 'bg-danger', status: 'failed' },
  ];
  const present = states.filter(({ count }) => count > 0);
  return (
    <section aria-label="Library" className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold tracking-tight">
        {formatCount(total, 'document')}
        <span className="text-base font-normal tracking-normal text-text-muted">
          {folders > 0 && ` in ${formatCount(folders, 'folder')}`}
          {pages > 0 && `, ${formatCount(pages, 'page')}`}
        </span>
      </h2>
      {present.length > 1 && (
        <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full">
          {present.map(({ name, count, color }) => (
            <div key={name} className={classNames('min-w-1', color)} style={{ flexGrow: count }} />
          ))}
        </div>
      )}
      <ul className="flex flex-wrap items-center gap-x-6 gap-y-1">
        {present.map(({ name, count, color, status }) => (
          <li key={name}>
            <button
              type="button"
              onClick={() => navigate({ area: 'library', status })}
              className="flex items-center gap-2 rounded-sm underline-offset-2 hover:underline"
            >
              <span aria-hidden className={classNames('size-2 rounded-full', color)} />
              {formatNumber(count)} {name}
            </button>
          </li>
        ))}
        {missing > 0 && (
          <li>
            <button
              type="button"
              onClick={() => navigate({ area: 'library', status: 'missing' })}
              className="rounded-sm text-text-muted underline-offset-2 hover:underline"
            >
              {formatNumber(missing)} without {missing === 1 ? 'its' : 'their'} original file
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

type LibraryStatusFilter = Extract<Route, { area: 'library' }>['status'];
