import { SCAN_MODEL_OPTIONS } from "../../workers/ai/scan-prompt.js";

/**
 * Asks Workers AI directly, with the model and settings the worker will use, so
 * the prompt can be judged before the worker is changed or deployed.
 */

export const SCAN_MODEL = "@cf/google/gemma-4-26b-a4b-it";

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
