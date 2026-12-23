import { useCallback, useEffect, useRef, useState } from "react";
import { askCatchUp } from "@/lib/recording/catchUp";
import type { CatchUpMinutes } from "@/lib/validation";

export interface CatchUp {
  minutes: CatchUpMinutes;
  /** When it was asked for, in seconds into the recording. */
  atSeconds: number;
  /** The answer so far. */
  text: string;
  status: "writing" | "done" | "failed";
  error: string | null;
}

const NOT_SENT = "Couldn't send the latest part of the lecture. Check your connection.";

/**
 * The catch-up on screen, if any. `sendLatest` uploads the newest words first,
 * as the server summarizes what it has stored.
 */
export function useCatchUp(recordingId: string, sendLatest: () => Promise<void>) {
  const [catchUp, setCatchUp] = useState<CatchUp | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function ask(minutes: CatchUpMinutes, atSeconds: number) {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    // An answer that was closed or replaced must not change the one on screen.
    const update = (changes: Partial<CatchUp>) => {
      if (!signal.aborted) setCatchUp((current) => current && { ...current, ...changes });
    };

    setCatchUp({ minutes, atSeconds, text: "", status: "writing", error: null });
    try {
      await sendLatest();
    } catch (error) {
      console.warn("Couldn't upload the transcript before catching up.", error);
      return update({ status: "failed", error: NOT_SENT });
    }
    // Closed meanwhile: asking now would only use up one of the day's questions.
    if (signal.aborted) return;
    const error = await askCatchUp(recordingId, minutes, { signal, onText: (text) => update({ text }) });
    update({ status: error ? "failed" : "done", error });
  }

  const close = useCallback(() => {
    request.current?.abort();
    setCatchUp(null);
  }, []);

  return { catchUp, ask, close };
}
