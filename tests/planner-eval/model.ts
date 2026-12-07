import { askScanWorker } from "@/server/ai";
import { SCAN_MODEL_OPTIONS, type UpcomingItem } from "../../workers/ai/scan-prompt.js";

/**
 * Asks Workers AI directly, with the model and settings the worker will use, so
 * the prompt can be judged before the worker is changed or deployed.
 */

export const SCAN_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** One piece of a transcript to the model's answer, or null when there is none. */
export type Ask = (piece: { text: string; lectureDate: string; upcoming: UpcomingItem[] }) => Promise<string | null>;

/** Made up, so the evaluation has a rate limit of its own at the worker. */
const EVAL_ID = "e0000000-0000-4000-8000-000000000000";
const RATE_LIMIT_WAIT_MS = 61_000;

/** Asks the deployed worker as a saved lecture does, with the prompt it was deployed with. */
export function deployedWorker({ wait = (ms: number) => new Promise((done) => setTimeout(done, ms)), fetchImpl = fetch } = {}): Ask {
  return async function ask(piece) {
    const reply = await askScanWorker({ userId: EVAL_ID, recordingId: EVAL_ID, ...piece, fetchImpl });
    if ("answer" in reply) return reply.answer;
    if (reply.status === 429) {
      await wait(RATE_LIMIT_WAIT_MS);
      return ask(piece);
    }
    // Without the variables every transcript would fail, so it stops the run.
    if (reply.status === 503) throw new Error(reply.error);
    console.error(reply.error);
    return null;
  };
}

export function workersAi({
  accountId,
  apiToken,
  fetchImpl = fetch,
}: {
  accountId: string;
  apiToken: string;
  fetchImpl?: typeof fetch;
}) {
  return async (messages: { role: string; content: string }[]): Promise<string | null> => {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${SCAN_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages, ...SCAN_MODEL_OPTIONS }),
      signal: AbortSignal.timeout(180_000),
    });
    // A bad token or a used-up allocation would fail every transcript, so it stops the run.
    if (!res.ok) throw new Error(`Workers AI answered ${res.status}: ${(await res.text()).slice(0, 500)}`);

    const { result } = (await res.json()) as {
      result?: { response?: unknown; choices?: { finish_reason?: string; message?: { content?: string | null } }[] };
    };
    const choice = result?.choices?.[0];
    if (choice?.finish_reason === "length") return null;
    const text = choice?.message?.content ?? result?.response;
    // In JSON mode some models hand back the object itself.
    if (text && typeof text === "object") return JSON.stringify(text);
    return typeof text === "string" ? text : null;
  };
}
