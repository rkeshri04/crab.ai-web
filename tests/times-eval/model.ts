import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { askWorker } from "@/server/ai";
import worker from "../../workers/ai/index.js";

/** Asks as the app does, through the deployed worker or through this folder's code of it. */

/** A question about a transcript to the answer, or null when there is none. */
export type Ask = (transcript: string, message: string) => Promise<string | null>;

/** Made up, so the evaluation has a rate limit of its own at the worker. */
const EVAL_ID = "e0000000-0000-4000-8000-000000000002";
const RATE_LIMIT_WAIT_MS = 61_000;

export function asker({ wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), fetchImpl = fetch } = {}): Ask {
  return async function ask(transcript, message) {
    const reply = await askWorker({ userId: EVAL_ID, recordingId: EVAL_ID, transcript, history: [], message, fetchImpl });
    if ("stream" in reply) return (await new Response(reply.stream).text()).trim() || null;
    if (reply.status === 429) {
      await wait(RATE_LIMIT_WAIT_MS);
      return ask(transcript, message);
    }
    // Without the variables every question would fail, so it stops the run.
    if (reply.status === 503) throw new Error(reply.error);
    console.error(reply.error);
    return null;
  };
}

/** The worker's code as it is here, with its model calls going to Workers AI, so that a prompt can be judged before it is deployed. */
export function localWorker({ accountId, apiToken, fetchImpl = fetch }: { accountId: string; apiToken: string; fetchImpl?: typeof fetch }): typeof fetch {
  // Workers have it, Node doesn't.
  Object.assign(crypto.subtle, { timingSafeEqual: (a: ArrayBuffer, b: ArrayBuffer) => timingSafeEqual(new Uint8Array(a), new Uint8Array(b)) });
  const env = {
    CRAB_AI_WORKER_SECRET: process.env.CRAB_AI_WORKER_SECRET,
    AI_RATE_LIMITER: { limit: async () => ({ success: true }) },
    WORKER_AI_BIND: {
      async run(model: string, input: unknown) {
        const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!res.ok) throw new Error(`Workers AI answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
        return res.body;
      },
    },
  };
  return (url, init) => worker.fetch(new Request(url, init), env);
}

/** The code here, or with TIMES_EVAL_TARGET=worker the worker the app is set to. */
export function target(): { suffix: string; ask: Ask } {
  if (process.env.TIMES_EVAL_TARGET === "worker") {
    // CRAB_AI_WORKER_URL and CRAB_AI_WORKER_SECRET, as the app reads them.
    process.loadEnvFile(path.join(import.meta.dirname, "../../.env"));
    return { suffix: "-worker", ask: asker() };
  }
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: apiToken } = process.env;
  if (!accountId || !apiToken) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or TIMES_EVAL_TARGET=worker.");
  process.env.CRAB_AI_WORKER_URL = "http://localhost/";
  process.env.CRAB_AI_WORKER_SECRET = "local".repeat(8);
  return { suffix: "", ask: asker({ fetchImpl: localWorker({ accountId, apiToken }) }) };
}
