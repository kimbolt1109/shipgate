import { useEffect, useRef, type RefObject } from "react";

/**
 * Keeps keyboard focus where a person expects it. A button that is disabled while it works, or
 * that is gone when the work is done, drops the focus: when `isEngaged` ends, this puts it on the
 * first control of the returned element, or on the element itself. Focus that a person has moved
 * elsewhere in the meantime stays where it is, and the page does not scroll.
 */
export function useFocusReturn<T extends HTMLElement>(isEngaged: boolean): RefObject<T | null> {
  const ref = useRef<T>(null);
  const wasEngaged = useRef(isEngaged);

  useEffect(() => {
    const hasEnded = wasEngaged.current && !isEngaged;
    wasEngaged.current = isEngaged;
    const container = ref.current;
    const active = document.activeElement;
    const isLost = active === null || active === document.body;
    if (!hasEnded || container === null || !(isLost || container.contains(active))) {
      return;
    }
    const control = container.querySelector<HTMLElement>("textarea, select, button:not(:disabled)");
    (control ?? container).focus({ preventScroll: true });
  }, [isEngaged]);

  return ref;
}
