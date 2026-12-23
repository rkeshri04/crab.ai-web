import { useSyncExternalStore } from "react";
import type { ResumePoint } from "@/lib/recording/recorder";

/**
 * Hands a new or resumed recording from the dashboard to the live session screen
 * (/recording). In memory only: a page reload loses it, and /recording then
 * sends the user back to the dashboard.
 */
export interface LiveSession {
  recordingId: string;
  title: string;
  language: string;
  resume?: ResumePoint;
  /** The iOS app transcribes it, instead of the browser. */
  inApp?: boolean;
}

let current: LiveSession | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function startLiveSession(session: LiveSession) {
  current = session;
  emit();
}

export function endLiveSession() {
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLiveSession() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
