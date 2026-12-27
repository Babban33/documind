import { type RefObject, useEffect } from 'react';

const settleTimeMs = 1000;

/**
 * Scrolls to an element when it appears. Content above it can still change its size, so this
 * repeats for a moment, unless the user starts to scroll.
 */
export function useKeepInView(ref: RefObject<Element | null>): void {
  useEffect(() => {
    const end = performance.now() + settleTimeMs;
    let frame = 0;
    const step = () => {
      const element = ref.current;
      const view = element?.closest('[role="region"]');
      if (!element || !view) return;
      const { top, bottom } = element.getBoundingClientRect();
      const bounds = view.getBoundingClientRect();
      if (top < bounds.top || bottom > bounds.bottom) {
        void element.scrollIntoView({ block: 'center' });
      }
      if (performance.now() < end) frame = requestAnimationFrame(step);
    };
    step();
    const stop = () => cancelAnimationFrame(frame);
    const events = ['wheel', 'pointerdown', 'keydown'];
    for (const name of events) window.addEventListener(name, stop);
    return () => {
      stop();
      for (const name of events) window.removeEventListener(name, stop);
    };
  }, [ref]);
}
