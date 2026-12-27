import { type RefObject, useLayoutEffect } from 'react';
import { type Route, useNavigation } from './navigation';

const positions = new WeakMap<Route, number>();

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
