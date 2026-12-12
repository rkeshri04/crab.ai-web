import "server-only";
import { z } from "zod";
import type { ChatSource } from "@/lib/chat-context";
import { EMBED_DIMENSIONS } from "@/lib/recording-index";
import type { ChatMessage } from "@/lib/validation";
import type { UpcomingItem } from "../../workers/ai/scan-prompt.js";

/**
 * Calls the Crab.ai AI worker (workers/ai) from the server. The browser never
 * talks to the worker: it calls /api/ai/chat or /api/chat, which check the
 * session and load the transcripts and history themselves. The Planner scan
 * (server/planner-scan.ts) runs on the server alone.
 */

/**
 * What the worker sees of the transcript (it truncates to the same length).
 * The model's context is 256k tokens; 600k characters is about 150k of them,
 * which leaves room for the history, the prompt and a long answer.
 */
export const WORKER_TRANSCRIPT_CHARS = 600_000;
/** Most recent turns sent as context (the worker caps it too). */
export const WORKER_HISTORY_TURNS = 10;
const WORKER_HISTORY_MESSAGE_CHARS = 8_000;
/** How long the worker gets to start answering (a huge transcript takes a while to read). The answer itself streams with no total limit. */
const FIRST_BYTE_TIMEOUT_MS = 120_000;

const workerEnvSchema = z.object({
  CRAB_AI_WORKER_URL: z.url().refine((u) => {
    const { protocol, hostname } = new URL(u);
    return protocol === "https:" || hostname === "127.0.0.1" || hostname === "localhost";
  }, "CRAB_AI_WORKER_URL must use https (http only for localhost)."),
  CRAB_AI_WORKER_SECRET: z.string().min(32, "CRAB_AI_WORKER_SECRET must be at least 32 characters."),
});

/** Read per call, so a build without the variables still succeeds; requests then fail closed. */
function workerConfig() {
  const parsed = workerEnvSchema.safeParse({
    CRAB_AI_WORKER_URL: process.env.CRAB_AI_WORKER_URL,
    CRAB_AI_WORKER_SECRET: process.env.CRAB_AI_WORKER_SECRET,
  });
  if (!parsed.success) {
    console.error("AI worker is not configured:", z.prettifyError(parsed.error));
    return null;
  }
  return parsed.data;
}

/** The answer as a stream of UTF-8 text, or an error to show right away. */
export type WorkerResult = { stream: ReadableStream<Uint8Array> } | { error: string; status: number };

const workerHistory = (history: ChatMessage[]) =>
  history.slice(-WORKER_HISTORY_TURNS).map((h) => ({ role: h.role, message: h.message.slice(0, WORKER_HISTORY_MESSAGE_CHARS) }));

/** A question about one recording. */
export function askWorker({
  userId,
  recordingId,
  transcript,
  history,
  message,
  fetchImpl,
}: {
  userId: string;
  /** Keeps a recording's questions on one model instance so its prompt prefix stays cached. */
  recordingId: string;
  transcript: string;
  /** The earlier turns, without the new message (that is `message`). */
  history: ChatMessage[];
  message: string;
  fetchImpl?: typeof fetch;
}): Promise<WorkerResult> {
  return callWorker(
    userId,
    { transcript: transcript.slice(0, WORKER_TRANSCRIPT_CHARS), history: workerHistory(history), message, recordingId },
    { fetchImpl },
  );
}

/** A question about many recordings. The sources, catalog and Planner already fit the budget (lib/chat-context). */
export function askChatWorker({
  userId,
  chatId,
  sources,
  catalog,
  planner,
  history,
  message,
  signal,
  fetchImpl,
}: {
  userId: string;
  /** Keeps a chat's questions on one model instance, like a recording id above. */
  chatId: string;
  sources: ChatSource[];
  catalog: string;
  /** Today's date and the covered Planner items (lib/planner/chat). */
  planner: string;
  history: ChatMessage[];
  message: string;
  /** Gives up waiting for the answer to start. */
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<WorkerResult> {
  return callWorker(userId, { sources, catalog, planner, history: workerHistory(history), message, sessionId: chatId }, { signal, fetchImpl });
}

/** The Planner scan of one piece of a transcript. The answer arrives whole, as the model's JSON. */
export async function askScanWorker({
  userId,
  recordingId,
  text,
  lectureDate,
  upcoming,
  fetchImpl,
}: {
  userId: string;
  recordingId: string;
  text: string;
  /** The lecture's local date, YYYY-MM-DD. */
  lectureDate: string;
  upcoming: UpcomingItem[];
  fetchImpl?: typeof fetch;
}): Promise<{ answer: string } | { error: string; status: number }> {
  const result = await callWorker(userId, { scan: { text, lectureDate, upcoming }, sessionId: recordingId }, { fetchImpl, stream: false });
  if ("error" in result) return result;

  const body = await new Response(result.stream).json().catch(() => null);
  const parsed = z.object({ response: z.string() }).safeParse(body);
  return parsed.success ? { answer: parsed.data.response } : { error: "The AI service sent no answer.", status: 502 };
}

/** The index card of a transcript (workers/ai/card-prompt.js), which the app only embeds. */
export async function askCardWorker({
  userId,
  recordingId,
  text,
  fetchImpl,
}: {
  userId: string;
  recordingId: string;
  text: string;
  fetchImpl?: typeof fetch;
}): Promise<{ card: string } | { error: string; status: number }> {
  const result = await callWorker(
    userId,
    { card: { text: text.slice(0, WORKER_TRANSCRIPT_CHARS) }, sessionId: recordingId },
    { fetchImpl, stream: false },
  );
  if ("error" in result) return result;

  const body = await new Response(result.stream).json().catch(() => null);
  const parsed = z.object({ response: z.string().trim().min(1) }).safeParse(body);
  return parsed.success ? { card: parsed.data.response } : { error: "The AI service sent no card.", status: 502 };
}

/**
 * One vector for each text, in order. The caller keeps within the worker's
 * limits (lib/recording-index `embedBatches`). A wrong count or size is an error:
 * a vector against the wrong text would rank the wrong lecture.
 */
export async function askEmbedWorker({
  userId,
  texts,
  fetchImpl,
}: {
  userId: string;
  texts: string[];
  fetchImpl?: typeof fetch;
}): Promise<{ vectors: number[][] } | { error: string; status: number }> {
  const result = await callWorker(userId, { embed: { texts } }, { fetchImpl, stream: false });
  if ("error" in result) return result;

  const body = await new Response(result.stream).json().catch(() => null);
  const parsed = z.object({ vectors: z.array(z.array(z.number()).length(EMBED_DIMENSIONS)).length(texts.length) }).safeParse(body);
  return parsed.success ? parsed.data : { error: "The AI service sent unusable vectors.", status: 502 };
}

/** `signal` and the timeout only cover the wait for the answer to start (all of it, when it doesn't stream). */
async function callWorker(
  userId: string,
  payload: Record<string, unknown>,
  { signal, fetchImpl = fetch, stream = true }: { signal?: AbortSignal; fetchImpl?: typeof fetch; stream?: boolean },
): Promise<WorkerResult> {
  const config = workerConfig();
  if (!config) return { error: "The AI assistant isn't configured.", status: 503 };

  const body = JSON.stringify(stream ? { ...payload, stream } : payload);

  // The timer only covers the wait for the first byte; once the answer starts
  // streaming it can run as long as it needs.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), FIRST_BYTE_TIMEOUT_MS);
  const giveUp = () => controller.abort(signal?.reason);
  if (signal?.aborted) giveUp();
  signal?.addEventListener("abort", giveUp);
  const stopWaiting = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", giveUp);
  };

  let res: Response;
  try {
    res = await fetchImpl(config.CRAB_AI_WORKER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.CRAB_AI_WORKER_SECRET}`,
        "X-Crab-User-Id": userId,
        "Content-Type": "application/json",
      },
      body,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    stopWaiting();
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { error: "AI request timed out. Please try again.", status: 504 };
    }
    console.error("AI worker request failed", error);
    return { error: "AI service is unreachable. Please try again.", status: 502 };
  }

  stopWaiting();

  if (res.status === 429) {
    return { error: "Too many AI requests. Please wait a minute and try again.", status: 429 };
  }
  if (!res.ok || !res.body) {
    console.error("AI worker error", res.status, await res.text().catch(() => ""));
    return { error: `AI service error: ${res.status}`, status: 502 };
  }
  return { stream: res.body };
}
