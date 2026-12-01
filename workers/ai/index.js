/**
 * Crab.ai AI worker (Cloudflare Workers AI).
 *
 * Only the Crab.ai server calls this worker (src/app/api/ai/chat/route.ts);
 * browsers never do, so there is no CORS. Every request must carry:
 *
 *   Authorization: Bearer <CRAB_AI_WORKER_SECRET>
 *   X-Crab-User-Id: <the signed-in user's id>   (used for rate limiting)
 *   Content-Type: application/json
 *   { "transcript": string, "history": [{ role, message }], "message": string }
 *
 * Bindings (Worker → Settings → Variables and Secrets / Bindings, or wrangler.toml):
 *   WORKER_AI_BIND           Workers AI binding (required)
 *   CRAB_AI_WORKER_SECRET    secret, at least 32 characters (required; requests fail closed without it)
 *   AI_RATE_LIMITER          Rate Limiting binding, e.g. 20 requests / 60 s per user (recommended)
 *
 * Responses: 200 { response } · 400 bad body · 401 bad secret · 405 · 413 body too
 * large · 415 not JSON · 429 rate limited · 500 not configured · 502 model error.
 */

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 8000; // what the model sees
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 20;
const MAX_HISTORY_MESSAGE_CHARS = 12000;
const MIN_SECRET_LENGTH = 32;
const USER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });
}

/** Constant-time comparison: both sides are hashed first so lengths always match. */
async function secretsMatch(given, expected) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Reads the body as text, stopping as soon as it exceeds the limit. */
async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** Returns { transcript, history, message } or a string describing what is wrong. */
function parsePayload(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return "Body must be JSON.";
  }
  if (!body || typeof body !== "object") return "Body must be a JSON object.";

  const { transcript = "", history = [], message } = body;
  if (typeof transcript !== "string") return "transcript must be a string.";
  if (typeof message !== "string" || !message.trim()) return "message is required.";
  if (message.length > MAX_MESSAGE_CHARS) return `message must be at most ${MAX_MESSAGE_CHARS} characters.`;
  if (!Array.isArray(history)) return "history must be an array.";

  const turns = [];
  for (const h of history.slice(-MAX_HISTORY_TURNS)) {
    if (!h || (h.role !== "user" && h.role !== "assistant") || typeof h.message !== "string") {
      return "history entries must be { role: 'user' | 'assistant', message: string }.";
    }
    turns.push({ role: h.role, content: h.message.slice(0, MAX_HISTORY_MESSAGE_CHARS) });
  }
  return { transcript, history: turns, message };
}

const worker = {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return json({ error: "Method Not Allowed" }, 405, { Allow: "POST" });
    }

    // Fail closed if the secret was never configured.
    const expected = env.CRAB_AI_WORKER_SECRET;
    if (typeof expected !== "string" || expected.length < MIN_SECRET_LENGTH) {
      console.error("CRAB_AI_WORKER_SECRET is missing or shorter than 32 characters.");
      return json({ error: "Not configured" }, 500);
    }

    const auth = request.headers.get("Authorization") ?? "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!given || !(await secretsMatch(given, expected))) {
      return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
    }

    const userId = request.headers.get("X-Crab-User-Id") ?? "";
    if (!USER_ID_RE.test(userId)) return json({ error: "X-Crab-User-Id must be a user id." }, 400);

    if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
      return json({ error: "Content-Type must be application/json." }, 415);
    }

    // Per-user rate limit (Workers Rate Limiting binding).
    if (env.AI_RATE_LIMITER) {
      const { success } = await env.AI_RATE_LIMITER.limit({ key: userId });
      if (!success) return json({ error: "Too many requests" }, 429, { "Retry-After": "60" });
    } else {
      console.warn("AI_RATE_LIMITER binding is missing; requests are not rate limited.");
    }

    const raw = await readBody(request);
    if (raw === null) return json({ error: "Body too large" }, 413);
    const payload = parsePayload(raw);
    if (typeof payload === "string") return json({ error: payload }, 400);

    const systemPrompt = `You are Crab.ai, an AI assistant for lecture recordings. Use the provided transcript to answer user questions, summarize, extract action items, or clean up the text. If you don't know, say so. Be concise and helpful. When asked to summarize or generate notes, make sure to include key thematic sections, capturing all the specific data points, names, and other information.

Transcript:
${payload.transcript ? payload.transcript.slice(0, MAX_TRANSCRIPT_CHARS) : "No transcript provided."}`;

    const messages = [
      { role: "system", content: systemPrompt },
      ...payload.history,
      { role: "user", content: payload.message },
    ];

    let aiResponse;
    try {
      aiResponse = await env.WORKER_AI_BIND.run(MODEL, { messages, max_tokens: 2048 });
    } catch (err) {
      console.error("Workers AI error:", err);
      return json({ error: "AI model error" }, 502);
    }

    let responseText =
      aiResponse?.choices?.[0]?.message?.content ||
      aiResponse?.choices?.[0]?.text ||
      aiResponse?.response ||
      "";

    if (typeof responseText === "string") {
      responseText = responseText.replace(/<\|channel>thought[\s\S]*?<channel\|>/g, "").trim();
    } else {
      responseText = "";
    }

    if (!responseText) {
      responseText = "I'm sorry, I couldn't generate a response.";
    }

    return json({ response: responseText });
  },
};

export default worker;
