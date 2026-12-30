import type { RecentEvent } from '@shared/domain/overview';
import { type Route, useNavigation } from '../../app/navigation';
import { formatDateAndTime, formatNumber } from '../../lib/format';

/** What happened lately. Each entry opens what it is about. */
export function RecentEvents({ events }: { events: RecentEvent[] }) {
  const { navigate } = useNavigation();
  if (events.length === 0) return <p className="text-text-muted">Nothing happened yet.</p>;
  return (
    <ul className="divide-y divide-border border-y border-border">
      {events.map((event, index) => {
        const { text, route } = describe(event);
        return (
          <li key={index}>
            <button
              type="button"
              onClick={() => navigate(route)}
              className="flex w-full flex-col rounded-sm py-2 text-left hover:bg-surface-subtle"
            >
              <span className="line-clamp-2 break-words">{text}</span>
              <span className="text-text-muted">{formatDateAndTime(event.at)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function describe(event: RecentEvent): { text: string; route: Route } {
  switch (event.kind) {
    case 'added':
    case 'updated': {
      const names = event.documents.map(({ name }) => name).join(', ');
      const more = event.count - event.documents.length;
      const [first] = event.documents;
      return {
        text: `${event.kind === 'added' ? 'Added' : 'Updated'} ${names}${more > 0 ? ` and ${formatNumber(more)} more` : ''}`,
        route:
          event.count === 1 && first
            ? { area: 'document', documentId: first.id }
            : { area: 'library' },
      };
    }
    case 'summary': {
      const { scope, targetId, name } = event;
      const subject =
        scope === 'collection'
          ? 'the library'
          : scope === 'change'
            ? `the changes in ${name}`
            : name;
      return { text: `Summarised ${subject}`, route: { area: 'summary', scope, targetId } };
    }
    case 'comparison':
      return {
        text: `Compared ${event.documents.map(({ name }) => name).join(' with ')}`,
        route: { area: 'compare', documentIds: event.documents.map(({ id }) => id) },
      };
  }
}
