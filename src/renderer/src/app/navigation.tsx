import { createContext, type ReactNode, use, useMemo, useState } from 'react';
import type { Conversation } from '@shared/domain/chat';
import type { ValueKind } from '@shared/domain/insights';
import type { DocumentFilter } from '@shared/domain/library';
import type { SourceLocation } from '@shared/domain/location';
import type { SearchMode } from '@shared/domain/search';
import type { SummaryScope } from '@shared/domain/summaries';

export interface SourceTarget {
  location: SourceLocation;
  excerpt: string;
}

export interface SearchTerms {
  query: string;
  mode: SearchMode;
  filter: DocumentFilter;
}

export interface ExploreView {
  tab?: 'topics' | 'values' | 'shared';
  /** Shows only what belongs to this document. */
  documentId?: number | undefined;
  folderId?: number | undefined;
  kind?: ValueKind | undefined;
  text?: string | undefined;
  /** The value whose passages are open. */
  opened?: string | undefined;
}

export const settingsTabs = ['general', 'models', 'documents', 'storage', 'privacy'] as const;
export type SettingsTab = (typeof settingsTabs)[number];

export type Route =
  | { area: 'home' }
  | { area: 'library'; folderId?: number; status?: DocumentFilter['status'] }
  | {
      area: 'document';
      documentId: number;
      /** The newest version if this is missing. */
      versionNumber?: number;
      /** The passage to show and highlight. */
      target?: SourceTarget;
    }
  | { area: 'summary'; scope: SummaryScope; targetId: number }
  | { area: 'chat'; conversationId?: number; scope?: Conversation['scope'] }
  | { area: 'search'; terms?: SearchTerms }
  | { area: 'analytics'; tableId?: number }
  | ({ area: 'explore' } & ExploreView)
  | { area: 'compare'; documentIds: number[] }
  /** The text that two documents have in common. */
  | { area: 'passages'; firstId: number; secondId: number }
  | { area: 'settings'; tab?: SettingsTab };

interface Navigation {
  route: Route;
  navigate: (route: Route) => void;
  /** Like `navigate`, but going back skips the page as it was before. */
  replace: (route: Route) => void;
  /** Returns to the previous page, if there is one. */
  back: (() => void) | undefined;
}

const NavigationContext = createContext<Navigation | undefined>(undefined);

export function NavigationProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<Route[]>([{ area: 'home' }]);

  const navigation = useMemo<Navigation>(
    () => ({
      route: history.at(-1) ?? { area: 'home' },
      navigate: (route) => setHistory((previous) => [...previous.slice(-49), route]),
      replace: (route) => setHistory((previous) => [...previous.slice(0, -1), route]),
      back: history.length > 1 ? () => setHistory((previous) => previous.slice(0, -1)) : undefined,
    }),
    [history],
  );
  return <NavigationContext value={navigation}>{children}</NavigationContext>;
}

export function useNavigation(): Navigation {
  const navigation = use(NavigationContext);
  if (!navigation) throw new Error('useNavigation needs a NavigationProvider');
  return navigation;
}
