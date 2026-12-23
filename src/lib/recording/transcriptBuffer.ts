import { MAX_RECORDING_SECONDS } from "@/lib/validation";

// Final speech that hasn't been written to IndexedDB yet, with the time it was spoken.

/** A piece of transcript; times are whole seconds from the start of the recording. */
export interface TranscriptSegment {
  text: string;
  startTime: number;
  endTime: number;
}

export interface TranscriptBuffer {
  /** Speech is being heard (final or not): marks where the next segment starts. */
  heard(nowMs: number): void;
  /** Adds text the recognizer won't change anymore, and returns when it began, or null if it was blank. */
  addFinal(text: string, nowMs: number): number | null;
  /** Removes and returns the unsaved text, or null when there is none. */
  take(): TranscriptSegment | null;
  /** Returns a taken segment that couldn't be saved, ahead of anything newer. */
  putBack(segment: TranscriptSegment): void;
}

/** Whole seconds from the start of the recording, within what the server accepts. */
export function elapsedSeconds(startMs: number, nowMs: number) {
  return Math.min(MAX_RECORDING_SECONDS, Math.max(0, Math.floor((nowMs - startMs) / 1000)));
}

export function createTranscriptBuffer(recordingStartMs: number): TranscriptBuffer {
  let pending: TranscriptSegment | null = null;
  let heardSince: number | null = null;

  const secondsAt = (nowMs: number) => elapsedSeconds(recordingStartMs, nowMs);
  const join = (first: TranscriptSegment, second: TranscriptSegment): TranscriptSegment => ({
    text: `${first.text} ${second.text}`,
    startTime: first.startTime,
    endTime: second.endTime,
  });

  return {
    heard(nowMs) {
      heardSince ??= secondsAt(nowMs);
    },
    addFinal(text, nowMs) {
      const trimmed = text.trim();
      if (!trimmed) return null;
      const now = secondsAt(nowMs);
      const segment = { text: trimmed, startTime: heardSince ?? now, endTime: now };
      pending = pending ? join(pending, segment) : segment;
      heardSince = null;
      return segment.startTime;
    },
    take() {
      const segment = pending;
      pending = null;
      return segment;
    },
    putBack(segment) {
      pending = pending ? join(segment, pending) : segment;
    },
  };
}
