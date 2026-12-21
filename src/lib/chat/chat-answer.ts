import { parseChatStream, type ChatStream, type ChatStreamHeader } from "@/lib/chat/chat-stream";
import { localDate } from "@/lib/planner/dates";
import type { AiChatError } from "@/lib/validation";

/** Asks POST /api/chat for the answer to a chat's question and reads it as it arrives. */

/** Giving up after this long without anything new. */
export const CHAT_IDLE_TIMEOUT_MS = 150_000;

export const ANSWER_UNREACHABLE = "Couldn't reach the server. Check your connection.";
export const ANSWER_INTERRUPTED = "The answer was interrupted. Please try again.";
export const ANSWER_TIMED_OUT = "The answer took too long. Please try again.";

/**
 * `header` is null if the stream didn't get that far. With a header, an outcome
 * other than "answered" may have left the question claimed: whoever asked has to
 * release it with stopChatAnswer.
 */
export type ChatAnswerResult =
  | { outcome: "answered"; header: ChatStreamHeader; text: string }
  | { outcome: "failed"; header: ChatStreamHeader | null; text: string; error: string }
  | { outcome: "aborted"; header: ChatStreamHeader | null; text: string };

interface ReadOptions {
  /** Aborting it stops the answer. */
  signal: AbortSignal;
  /** Called with the answer so far, and what it is built from, each time more arrives. */
  onText: (text: string, context: ChatStreamHeader["context"]) => void;
  fetch?: typeof fetch;
  idleMs?: number;
}

export async function readChatAnswer(
  chatId: string,
  { signal, onText, fetch: send = fetch, idleMs = CHAT_IDLE_TIMEOUT_MS }: ReadOptions,
): Promise<ChatAnswerResult> {
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();

  let timedOut = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const waitForMore = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      timedOut = true;
      abort();
    }, idleMs);
  };

  let stream: ChatStream = { header: null, text: "", error: null };
  let responded = false;
  const aborted = (): ChatAnswerResult => ({ outcome: "aborted", header: stream.header, text: stream.text });
  const failed = (error: string): ChatAnswerResult => ({ outcome: "failed", header: stream.header, text: stream.text, error });

  try {
    waitForMore();
    const response = await send("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The server doesn't know the viewer's clock, which "due this week" depends on.
      body: JSON.stringify({ chatId, today: localDate(new Date().toISOString(), Intl.DateTimeFormat().resolvedOptions().timeZone) }),
      signal: request.signal,
    });
    responded = true;
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as Partial<AiChatError> | null;
      return failed(typeof body?.error === "string" ? body.error : `AI service error: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      waitForMore();
      received += decoder.decode(value, { stream: true });
      stream = parseChatStream(received);
      if (stream.header) onText(stream.text, stream.header.context);
    }
    stream = parseChatStream(received + decoder.decode());

    if (signal.aborted) return aborted();
    if (stream.error !== null) return failed(stream.error);
    if (!stream.header || !stream.text.trim()) return failed(ANSWER_INTERRUPTED);
    return { outcome: "answered", header: stream.header, text: stream.text };
  } catch (error) {
    if (signal.aborted) return aborted();
    if (timedOut) return failed(ANSWER_TIMED_OUT);
    console.error("Failed to read a chat answer", error);
    return failed(responded ? ANSWER_INTERRUPTED : ANSWER_UNREACHABLE);
  } finally {
    clearTimeout(idle);
    signal.removeEventListener("abort", abort);
    // Closes the connection if reading ended early.
    abort();
  }
}
