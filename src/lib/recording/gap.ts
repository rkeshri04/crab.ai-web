// A stretch of a live recording in which nothing was transcribed, and how the
// recording screen words it.

import { formatTime } from "@/lib/utils";
import { elapsedSeconds } from "./transcriptBuffer";

/** The page wasn't running (the computer slept or the tab was frozen), or recognition hung. */
export type GapCause = "sleep" | "stall";

export interface RecordingGap {
  cause: GapCause;
  /** Seconds into the recording where it began. */
  atSeconds: number;
  durationSeconds: number;
}

/** The gap between two clock times of a recording that started at `startMs`. */
export function toGap(cause: GapCause, startMs: number, fromMs: number, toMs: number): RecordingGap {
  return { cause, atSeconds: elapsedSeconds(startMs, fromMs), durationSeconds: Math.round((toMs - fromMs) / 1000) };
}

const CAUSES: Record<GapCause, string> = {
  sleep: "the computer slept or the page was paused",
  stall: "speech recognition stopped responding",
};

/** "About": neither cause can say exactly which word was the last one heard. */
export function describeGap({ cause, atSeconds, durationSeconds }: RecordingGap): string {
  const length = durationSeconds < 60 ? `${durationSeconds} seconds` : `${Math.round(durationSeconds / 60)} min`;
  return `About ${length} at ${formatTime(atSeconds)}: ${CAUSES[cause]}`;
}
