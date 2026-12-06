// Hands the microphone's loudness to the wave on the recording screen. It changes
// many times a second, too often to hold in React state.

export interface LevelFeed {
  /** A new reading, from 0 (silence) to 1 (full scale). */
  push(level: number): void;
  /** Returns a function that unsubscribes. */
  subscribe(listener: (level: number) => void): () => void;
}

export function createLevelFeed(): LevelFeed {
  const listeners = new Set<(level: number) => void>();
  return {
    push: (level) => listeners.forEach((listener) => listener(level)),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** A bar at rest, in percent of the wave's height. */
export const MIN_BAR = 12;
/** The loudness, in decibels, shown as the shortest and the tallest bar. */
const QUIET_DB = -50;
const LOUD_DB = -12;

/** How tall a bar is, in percent. Decibels, because that is how loudness is heard. */
export function barHeight(level: number): number {
  const share = (20 * Math.log10(level) - QUIET_DB) / (LOUD_DB - QUIET_DB);
  return MIN_BAR + (100 - MIN_BAR) * Math.min(1, Math.max(0, share));
}
