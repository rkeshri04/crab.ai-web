import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False while rendering on the server and during hydration, true afterwards.
 *
 * Anything that depends on the viewer's clock or time zone (the greeting,
 * recording dates) must wait for this: the server runs in UTC, so rendering it
 * there would show the wrong time and cause a hydration mismatch.
 */
export function useIsClient() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
