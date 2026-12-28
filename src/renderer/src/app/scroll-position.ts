import { type RefObject, useLayoutEffect } from 'react';
import { type Route, useNavigation } from './navigation';

const positions = new WeakMap<Route, number>();

/** Call this before replacing a route with one that shows the same page in another state. */
export function keepScrollPosition(from: Route, to: Route): void {
  positions.set(to, positions.get(from) ?? 0);
}

/**
 * Remembers how far a page was scrolled, so that going back shows the same part again. Call the
 * returned function when the element is scrolled.
 */
export function useScrollPosition(element: RefObject<HTMLElement | null>) {
  const { route } = useNavigation();
  useLayoutEffect(() => {
    element.current?.scrollTo(0, positions.get(route) ?? 0);
  }, [element, route]);
  return {
    save: (position: number) => void positions.set(route, position),
    isKnown: positions.has(route),
  };
}
