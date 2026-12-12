import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CARD_MODEL_OPTIONS, cardMessages, cleanCard } from "../../workers/ai/card-prompt.js";

/**
 * Asks Workers AI directly, with the models and prompt the worker uses, so
 * cards and ranking can be judged before the worker is changed or deployed.
 * Every answer is kept in a folder, so a rerun costs nothing and a changed
 * prompt or text asks again.
 */

// The same models as workers/ai/index.js.
export const CARD_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const EMBED_MODEL = "@cf/baai/bge-m3";
/** The worker's limit on texts in one call. */
const EMBED_BATCH = 100;
/**
 * Characters in one call. The model takes 60,000 tokens in a call and refuses more (a call of 100 passages
 * of 3,000 characters did), so a call stays at about half what the worker's own limit would let through.
 */
const EMBED_BATCH_CHARS = 100_000;

export interface RoutingModel {
  /** The index card of a transcript. */
  card(text: string): Promise<string>;
  /** One vector for each text, in order. */
  embed(texts: readonly string[]): Promise<number[][]>;
}

/** Where the answers are kept, under the folder of the cases. */
export const cacheDir = (casesDir: string) => path.join(casesDir, ".cache");

const keyOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Splits texts into calls of at most EMBED_BATCH texts and EMBED_BATCH_CHARS characters, keeping their order. */
function embedBatches(asked: readonly (readonly [string, string])[]): (readonly [string, string])[][] {
  const batches: (readonly [string, string])[][] = [];
  let chars = 0;
  for (const entry of asked) {
    const last = batches.at(-1);
    if (!last || last.length >= EMBED_BATCH || chars + entry[1].length > EMBED_BATCH_CHARS) {
      batches.push([entry]);
      chars = 0;
    } else last.push(entry);
    chars += entry[1].length;
  }
  return batches;
}

const isVector = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every(Number.isFinite);

export function workersAiModel({
  accountId,
  apiToken,
  cache,
  fetchImpl = fetch,
}: {
  accountId: string;
  apiToken: string;
  /** Folder for answers already paid for. */
  cache: string;
  fetchImpl?: typeof fetch;
}): RoutingModel {
  mkdirSync(cache, { recursive: true });
  const fileOf = (key: string) => path.join(cache, `${key}.json`);
  const remembered = (key: string): unknown => (existsSync(fileOf(key)) ? JSON.parse(readFileSync(fileOf(key), "utf8")) : undefined);
  const remember = (key: string, value: unknown) => writeFileSync(fileOf(key), JSON.stringify(value));

  async function run(model: string, body: unknown): Promise<unknown> {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
    // A bad token or a used-up allocation would fail every call, so it stops the run.
    if (!res.ok) throw new Error(`Workers AI answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
    return ((await res.json()) as { result?: unknown }).result;
  }

  return {
    async card(text) {
      const messages = cardMessages({ text });
      const key = keyOf({ model: CARD_MODEL, messages, options: CARD_MODEL_OPTIONS });
      const kept = remembered(key);
      if (typeof kept === "string") return kept;

      const result = (await run(CARD_MODEL, { messages, ...CARD_MODEL_OPTIONS })) as {
        response?: unknown;
        choices?: { message?: { content?: string | null } }[];
      };
      const card = cleanCard(result?.choices?.[0]?.message?.content ?? result?.response);
      if (!card) throw new Error("Workers AI wrote no card.");
      remember(key, card);
      return card;
    },

    async embed(texts) {
      const keys = texts.map((text) => keyOf({ model: EMBED_MODEL, text }));
      const vectors = new Map<string, number[]>();
      const missing = new Map<string, string>();
      keys.forEach((key, i) => {
        const kept = remembered(key);
        if (isVector(kept)) vectors.set(key, kept);
        else missing.set(key, texts[i]);
      });

      for (const batch of embedBatches([...missing])) {
        const result = (await run(EMBED_MODEL, { text: batch.map(([, text]) => text) })) as { data?: unknown };
        const data = result?.data;
        if (!Array.isArray(data) || data.length !== batch.length || !data.every(isVector)) {
          throw new Error("Workers AI returned unexpected embeddings.");
        }
        batch.forEach(([key], j) => {
          vectors.set(key, data[j]);
          remember(key, data[j]);
        });
      }
      return keys.map((key) => vectors.get(key)!);
    },
  };
}
