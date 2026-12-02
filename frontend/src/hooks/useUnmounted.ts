import { useEffect, useRef } from 'react';

/**
 * `true` once the component has unmounted, and `onUnmount` runs then. A
 * screen unmounts only when the page signs out (screens are hidden, not
 * unmounted, on navigation), so this is where it lets go of what it holds:
 * a Browser serial port would stay open, and its ingest socket sending,
 * with no screen left to stop it.
 *
 * Re-armed on mount, so StrictMode's mount → unmount → mount in development
 * leaves it `false`.
 */
export function useUnmounted(onUnmount: () => void) {
  const unmounted = useRef(false);
  const cleanup = useRef(onUnmount);
  useEffect(() => {
    cleanup.current = onUnmount;
  });
  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      cleanup.current();
    };
  }, []);
  return unmounted;
}
