import "server-only";
import { z } from "zod";
import type { ChatMessage } from "@/lib/validation";

/**
 * Calls the Crab.ai AI worker (workers/ai) from the server. The browser never
 * talks to the worker: it calls /api/ai/chat, which checks the session and
 * loads the transcript and history itself.
 */

/** What the worker sees of the transcript (it truncates to the same length). */
export const WORKER_TRANSCRIPT_CHARS = 8_000;
/** Most recent turns sent as context (the worker caps it too). */
export const WORKER_HISTORY_TURNS = 20;
const WORKER_HISTORY_MESSAGE_CHARS = 12_000;
const TIMEOUT_MS = 30_000;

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

const workerReplySchema = z.object({ response: z.string() });

export type WorkerResult = { response: string } | { error: string; status: number };

export async function askWorker({
  userId,
  transcript,
  history,
  message,
  fetchImpl = fetch,
}: {
  userId: string;
  transcript: string;
  history: ChatMessage[];
  message: string;
  fetchImpl?: typeof fetch;
}): Promise<WorkerResult> {
  const config = workerConfig();
  if (!config) return { error: "The AI assistant isn't configured.", status: 503 };

  const body = JSON.stringify({
    transcript: transcript.slice(0, WORKER_TRANSCRIPT_CHARS),
    history: history.slice(-WORKER_HISTORY_TURNS).map((h) => ({ role: h.role, message: h.message.slice(0, WORKER_HISTORY_MESSAGE_CHARS) })),
    message,
  });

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
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { error: "AI request timed out. Please try again.", status: 504 };
    }
    console.error("AI worker request failed", error);
    return { error: "AI service is unreachable. Please try again.", status: 502 };
  }

  if (res.status === 429) {
    return { error: "Too many AI requests. Please wait a minute and try again.", status: 429 };
  }
  if (!res.ok) {
    console.error("AI worker error", res.status, await res.text().catch(() => ""));
    return { error: `AI service error: ${res.status}`, status: 502 };
  }

  const parsed = workerReplySchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) {
    console.error("AI worker returned an unexpected body");
    return { error: "AI service error: invalid response", status: 502 };
  }
  return { response: parsed.data.response };
}
