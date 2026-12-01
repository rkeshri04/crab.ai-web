/**
 * Crab.ai AI worker (Cloudflare Workers AI).
 *
 * Only the Crab.ai server calls this worker (src/app/api/ai/chat/route.ts);
 * browsers never do, so there is no CORS. Every request must carry:
 *
 *   Authorization: Bearer <CRAB_AI_WORKER_SECRET>
 *   X-Crab-User-Id: <the signed-in user's id>   (used for rate limiting)
 *   Content-Type: application/json
 *   { "transcript": string, "history": [{ role, message }], "message": string,
 *     "recordingId"?: uuid, "stream"?: boolean }
 *
 * recordingId becomes the x-session-affinity header, so follow-up questions about the
 * same recording land on the same model instance and reuse its cached prompt prefix
 * (cheaper and faster time to first token). The transcript goes first in the prompt
 * and never changes between turns, which is what makes the prefix cacheable.
 *
 * Bindings (Worker → Settings → Variables and Secrets / Bindings, or wrangler.toml):
 *   WORKER_AI_BIND           Workers AI binding (required)
 *   CRAB_AI_WORKER_SECRET    secret, at least 32 characters (required; requests fail closed without it)
 *   AI_RATE_LIMITER          Rate Limiting binding, e.g. 20 requests / 60 s per user (recommended)
 *   AI_GATEWAY_ID            optional variable: route model calls through this AI Gateway
 *                            (analytics, logs, cost tracking). Leave unset to call Workers AI directly.
 *
 * Add "stream": true to get the answer as a text/plain stream, token by token, instead
 * of one JSON body. 
 * Responses: 200 { response } (or the text stream) · 400 bad body · 401 bad secret · 405 · 413 body too
 * large · 415 not JSON · 429 rate limited · 500 not configured · 502 model error.
 */

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_BODY_BYTES = 2 * 1024 * 1024;
// The model's context is 256k tokens (~4 chars each). ~600k chars of transcript is
// ~150k tokens, which leaves room for 20 turns of history, the prompt and the reply.
const MAX_TRANSCRIPT_CHARS = 600_000; // what the model sees
const MAX_OUTPUT_TOKENS = 8192;
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_MESSAGE_CHARS = 8000;
const MIN_SECRET_LENGTH = 32;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const { transcript = "", history = [], message, stream = false, recordingId } = body;
  if (recordingId !== undefined && (typeof recordingId !== "string" || !UUID_RE.test(recordingId))) {
    return "recordingId must be a recording id.";
  }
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
  return { transcript, history: turns, message, stream: stream === true, recordingId };
}

const THOUGHT_OPEN = "<|channel>";
const THOUGHT_CLOSE = "<channel|>";

/** Longest suffix of `text` that is a proper prefix of `tag` (a tag split across chunks). */
function partialTagLength(text, tag) {
  for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) {
    if (text.endsWith(tag.slice(0, n))) return n;
  }
  return 0;
}

/** Removes <|channel>thought ... <channel|> blocks from text that arrives in pieces. */
function createThoughtFilter() {
  let buffer = "";
  let inThought = false;
  return {
    push(text) {
      buffer += text;
      let out = "";
      for (;;) {
        if (inThought) {
          const end = buffer.indexOf(THOUGHT_CLOSE);
          if (end === -1) {
            buffer = buffer.slice(buffer.length - partialTagLength(buffer, THOUGHT_CLOSE));
            return out;
          }
          buffer = buffer.slice(end + THOUGHT_CLOSE.length);
          inThought = false;
        } else {
          const start = buffer.indexOf(THOUGHT_OPEN);
          if (start === -1) {
            const keep = partialTagLength(buffer, THOUGHT_OPEN);
            out += buffer.slice(0, buffer.length - keep);
            buffer = buffer.slice(buffer.length - keep);
            return out;
          }
          out += buffer.slice(0, start);
          buffer = buffer.slice(start + THOUGHT_OPEN.length);
          inThought = true;
        }
      }
    },
    flush() {
      const rest = inThought ? "" : buffer;
      buffer = "";
      return rest;
    },
  };
}

/** The text in one Workers AI stream event (native or OpenAI-style), or "". */
function eventText(event) {
  const choice = event?.choices?.[0];
  const text = choice?.delta?.content ?? choice?.text ?? event?.response;
  return typeof text === "string" ? text : "";
}

/** Turns the Workers AI event stream (SSE) into a plain text stream of the answer. */
function toTextStream(events) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const filter = createThoughtFilter();
  let pending = "";
  let sentAny = false;

  const emit = (controller, text) => {
    const clean = sentAny ? text : text.replace(/^\s+/, "");
    if (!clean) return;
    sentAny = true;
    controller.enqueue(encoder.encode(clean));
  };
  const handleLine = (controller, line) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      emit(controller, filter.push(eventText(JSON.parse(data))));
    } catch {
      // A malformed event is skipped rather than ending the answer.
    }
  };

  return events.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) handleLine(controller, line.trim());
      },
      flush(controller) {
        handleLine(controller, (pending + decoder.decode()).trim());
        emit(controller, filter.flush());
        if (!sentAny) controller.enqueue(encoder.encode(EMPTY_REPLY));
      },
    }),
  );
}

const EMPTY_REPLY = "I'm sorry, I couldn't generate a response."; // same text as AI_EMPTY_REPLY in src/lib/validation.ts

/** Per-call options: session affinity for prompt caching, and the AI Gateway when one is configured. */
function modelOptions(env, session) {
  const options = { extraHeaders: { "x-session-affinity": session } };
  if (typeof env.AI_GATEWAY_ID === "string" && env.AI_GATEWAY_ID) options.gateway = { id: env.AI_GATEWAY_ID };
  return options;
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
    if (!UUID_RE.test(userId)) return json({ error: "X-Crab-User-Id must be a user id." }, 400);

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

    const transcriptText = payload.transcript.slice(0, MAX_TRANSCRIPT_CHARS);
    const cutNote =
      payload.transcript.length > transcriptText.length
        ? `\n\n[Note: this transcript is very long. Only the first ${transcriptText.length} of ${payload.transcript.length} characters are shown, so the end is missing. Say so if the answer depends on it.]`
        : "";

    const systemPrompt = `You are Crab.ai, an AI assistant for lecture recordings. Use the provided transcript to answer user questions, summarize, extract action items, or clean up the text. If you don't know, say so. Be concise and helpful. When asked to summarize or generate notes, make sure to include key thematic sections, capturing all the specific data points, names, and other information.

Transcript:
${transcriptText ? transcriptText + cutNote : "No transcript provided."}`;

    const messages = [
      { role: "system", content: systemPrompt },
      ...payload.history,
      { role: "user", content: payload.message },
    ];

    const runOptions = modelOptions(env, payload.recordingId ?? userId);

    if (payload.stream) {
      try {
        const events = await env.WORKER_AI_BIND.run(MODEL, { messages, max_tokens: MAX_OUTPUT_TOKENS, stream: true }, runOptions);
        if (!(events instanceof ReadableStream)) throw new Error("Workers AI did not return a stream.");
        return new Response(toTextStream(events), {
          headers: { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      } catch (err) {
        console.error("Workers AI error:", err);
        return json({ error: "AI model error" }, 502);
      }
    }

    let aiResponse;
    try {
      aiResponse = await env.WORKER_AI_BIND.run(MODEL, { messages, max_tokens: MAX_OUTPUT_TOKENS }, runOptions);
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
      responseText = EMPTY_REPLY;
    }

    return json({ response: responseText });
  },
};

export default worker;
