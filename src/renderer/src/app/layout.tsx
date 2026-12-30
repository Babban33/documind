import {
  ChartNoAxesColumn,
  Compass,
  FolderOpen,
  House,
  MessageSquareText,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { type ComponentType, lazy, Suspense } from 'react';
import { APP_NAME } from '@shared/app-info';
import { LoadingState } from '../components/states';
import { ActivityStatus } from '../features/library/activity-status';
import { classNames } from '../lib/class-names';
import { type Route, useNavigation } from './navigation';

const DashboardPage = lazy(() => import('../features/dashboard/dashboard-page'));
const LibraryPage = lazy(() => import('../features/library/library-page'));
const ViewerPage = lazy(() => import('../features/viewer/viewer-page'));
const SummaryPage = lazy(() => import('../features/summary/summary-page'));
const ChatPage = lazy(() => import('../features/chat/chat-page'));
const SearchPage = lazy(() => import('../features/search/search-page'));
const AnalyticsPage = lazy(() => import('../features/analytics/analytics-page'));
const ExplorePage = lazy(() => import('../features/insights/explore-page'));
const ComparePage = lazy(() => import('../features/insights/compare-page'));
const PassagesPage = lazy(() => import('../features/insights/passages-page'));
const SettingsPage = lazy(() => import('../features/settings/settings-page'));

const pages: Record<Route['area'], ComponentType> = {
  home: DashboardPage,
  library: LibraryPage,
  document: ViewerPage,
  summary: SummaryPage,
  chat: ChatPage,
  search: SearchPage,
  analytics: AnalyticsPage,
  explore: ExplorePage,
  compare: ComparePage,
  passages: PassagesPage,
  settings: SettingsPage,
};

const areas = [
  { area: 'home', label: 'Home', Icon: House },
  { area: 'library', label: 'Library', Icon: FolderOpen },
  { area: 'chat', label: 'Chat', Icon: MessageSquareText },
  { area: 'search', label: 'Search', Icon: Search },
  { area: 'explore', label: 'Explore', Icon: Compass },
  { area: 'analytics', label: 'Analytics', Icon: ChartNoAxesColumn },
  { area: 'settings', label: 'Settings', Icon: Settings },
] as const;

/** Pages that open from another area belong to it. */
const parents: Partial<Record<Route['area'], Route['area']>> = {
  document: 'library',
  summary: 'library',
  compare: 'explore',
  passages: 'explore',
};

export function Layout() {
  const { route, navigate } = useNavigation();
  const Page = pages[route.area];
  const activeArea = parents[route.area] ?? route.area;

  return (
    <div className="flex h-full">
      <aside className="flex w-52 shrink-0 flex-col border-r border-border bg-surface px-3 py-4">
        <p className="px-2.5 pb-4 text-base font-semibold tracking-tight">{APP_NAME}</p>
        <nav aria-label="Main">
          <ul className="flex flex-col gap-0.5">
            {areas.map(({ area, label, Icon }) => (
              <li key={area}>
                <button
                  type="button"
                  aria-current={area === activeArea ? 'page' : undefined}
                  onClick={() => navigate({ area })}
                  className={classNames(
                    'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left transition-colors',
                    area === activeArea
                      ? 'bg-primary-soft font-medium text-on-primary-soft'
                      : 'text-text-muted hover:bg-surface-subtle hover:text-text',
                  )}
                >
                  <Icon size={17} aria-hidden />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto flex flex-col gap-3 px-2.5 text-text-muted">
          <ActivityStatus />
          <p className="flex items-center gap-2">
            <ShieldCheck size={16} aria-hidden />
            Works offline
          </p>
        </div>
      </aside>
      <main className="min-w-0 grow">
        <Suspense fallback={<LoadingState />}>
          <Page />
        </Suspense>
      </main>
    </div>
  );
}
