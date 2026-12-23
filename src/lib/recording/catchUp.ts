import { ANSWER_INTERRUPTED, ANSWER_TIMED_OUT, ANSWER_UNREACHABLE } from "@/lib/chat/chat-answer";
import { AI_STREAM_ERROR_MARKER, type AiChatError, type CatchUpMinutes } from "@/lib/validation";

/** "Catch me up": a short summary of the last few minutes of a live recording. */

/** Less text than this (about 20 seconds of speech) is quicker to read than its summary. */
export const MIN_CATCH_UP_CHARS = 200;
/** The answer is a few lines, so one that takes longer than this has got stuck. */
const TIMEOUT_MS = 60_000;

/** What a catch-up covers, `atSeconds` being when it was asked for. */
export function catchUpTitle(minutes: CatchUpMinutes, atSeconds: number) {
  return coversEverything(minutes, atSeconds) ? "The lecture so far" : `Last ${minutes} minutes`;
}

/** Whether going further back would find nothing more. */
export const coversEverything = (minutes: CatchUpMinutes, atSeconds: number) => atSeconds <= minutes * 60;

interface AskOptions {
  /** Aborting it stops the answer. */
  signal: AbortSignal;
  /** Called with the answer so far each time more arrives. */
  onText: (text: string) => void;
}

/** Asks POST /api/ai/catch-up and reads the answer as it arrives. Resolves with what went wrong, or null. */
export async function askCatchUp(recordingId: string, minutes: CatchUpMinutes, { signal, onText }: AskOptions): Promise<string | null> {
  let responded = false;
  try {
    const response = await fetch("/api/ai/catch-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recordingId, minutes }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    responded = true;
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as Partial<AiChatError> | null;
      return body?.error ?? `AI service error: ${response.status}`;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = "";
    for (;;) {
      const { done, value } = await reader.read();
      received += decoder.decode(value, { stream: !done });
      const [text, error] = received.split(AI_STREAM_ERROR_MARKER);
      onText(text);
      if (done) return error ?? (text.trim() ? null : ANSWER_INTERRUPTED);
    }
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") return ANSWER_TIMED_OUT;
    return responded ? ANSWER_INTERRUPTED : ANSWER_UNREACHABLE;
  }
}
