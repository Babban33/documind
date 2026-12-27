import { createContext, type ReactNode, use, useMemo, useState } from 'react';
import type { SourceLocation } from '@shared/domain/location';

export interface SourceTarget {
  location: SourceLocation;
  excerpt: string;
}

export type Route =
  | { area: 'home' }
  | { area: 'library'; folderId?: number }
  | {
      area: 'document';
      documentId: number;
      /** The newest version if this is missing. */
      versionNumber?: number;
      /** The passage to show and highlight. */
      target?: SourceTarget;
    }
  | { area: 'chat'; conversationId?: number }
  | { area: 'search'; query?: string }
  | { area: 'analytics'; tableId?: number }
  | { area: 'settings' };

interface Navigation {
  route: Route;
  navigate: (route: Route) => void;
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
