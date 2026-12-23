// A stretch of a live recording in which nothing was transcribed, and how the
// recording screen words it.

import { formatTime } from "@/lib/utils";
import { elapsedSeconds } from "./transcriptBuffer";

/** The page wasn't running (the computer slept or the tab was frozen), was hidden on a phone, recognition hung, or it failed. In the iOS app also: something else had the microphone, or another one was connected. */
export type GapCause = "sleep" | "hidden" | "stall" | "outage" | "interrupted" | "device";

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
  hidden: "Crab.ai was in the background or the screen was locked",
  stall: "speech recognition stopped responding",
  outage: "speech recognition wasn't available",
  interrupted: "a call or another app was using the microphone",
  device: "the microphone changed",
};

/** Only sleep and being hidden certainly lose speech: during a hang or failure nobody may have been speaking. */
export function gapsTitle(gaps: RecordingGap[]): string {
  const certain = gaps.some((gap) => gap.cause === "sleep" || gap.cause === "hidden");
  return `Part of this recording ${certain ? "is" : "may be"} missing`;
}

/** "About": no cause can say exactly which word was the last one heard. */
export function describeGap({ cause, atSeconds, durationSeconds }: RecordingGap): string {
  const length = durationSeconds < 60 ? `${durationSeconds} seconds` : `${Math.round(durationSeconds / 60)} min`;
  return `About ${length} at ${formatTime(atSeconds)}: ${CAUSES[cause]}`;
}
