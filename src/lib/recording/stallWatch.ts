// Decides when speech recognition has hung: the microphone keeps hearing speech,
// but the recognizer delivers nothing. Some browsers do that without ever ending
// or reporting an error. Silence is not a stall.

/**
 * This much speech without a single result is a stall. Only voiced moments count,
 * so it is 10 seconds of talking or more; results normally arrive within 2.
 * Not yet tuned against real lectures.
 */
export const STALL_SPEECH_MS = 5_000;
/** A pause this long starts the count over, so scattered noises never add up. */
export const QUIET_RESET_MS = 5_000;
/**
 * The most one sample counts for. A hidden or frozen page samples rarely, and one
 * reading says nothing about the time since the last.
 */
const MAX_SAMPLE_MS = 200;

export interface StallWatch {
  /**
   * Takes one reading of the microphone. Returns null, or, once the speech with
   * no result adds up to a stall, the time that speech began.
   */
  sample(speech: boolean, nowMs: number): number | null;
  /** The recognizer delivered a result or was replaced: starts over. */
  reset(): void;
}

export function createStallWatch(): StallWatch {
  /** Speech no result has answered yet. */
  let unanswered: { sinceMs: number; heardMs: number; lastMs: number } | null = null;
  let lastSampleMs: number | null = null;

  return {
    sample(speech, nowMs) {
      const covers = lastSampleMs === null ? 0 : Math.min(MAX_SAMPLE_MS, nowMs - lastSampleMs);
      lastSampleMs = nowMs;
      if (unanswered && nowMs - unanswered.lastMs > QUIET_RESET_MS) unanswered = null;
      if (!speech) return null;

      unanswered ??= { sinceMs: nowMs, heardMs: 0, lastMs: nowMs };
      unanswered.heardMs += covers;
      unanswered.lastMs = nowMs;
      return unanswered.heardMs >= STALL_SPEECH_MS ? unanswered.sinceMs : null;
    },
    reset() {
      // The next sample mustn't be credited with time from before this.
      unanswered = lastSampleMs = null;
    },
  };
}
