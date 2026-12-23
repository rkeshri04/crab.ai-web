// Stand-in for the Cloudflare AI worker during E2E runs.
// The Next server calls it exactly like the real worker (POST /, Bearer secret,
// X-Crab-User-Id). Tests control it over HTTP (see stubAi in app.ts):
//   POST /__stub/config  { status, reply }   sets the next answers, clears the log
//   GET  /__stub/requests                    what the server sent so far
// Questions across recordings (a body with `sources`) are configured and logged
// apart, under /__stub/chat/, so that specs running side by side don't mix:
//   POST /__stub/chat/config  { status, reply, hold }  with `hold`, only half the answer is sent
//   GET  /__stub/chat/requests
//   POST /__stub/chat/release                          sends the rest of held answers
// Planner scans (a body with `scan`) run after every save, so they have their own
// log under /__stub/scan/ too. Until configured they find nothing, and each
// configuration adds to what they find: specs run side by side, and the app drops
// whatever the scanned lecture didn't say.
// Indexing (bodies with `embed`) runs after every save and after chat questions,
// so it has its own log, GET /__stub/index/requests. It works unless
// POST /__stub/index/config { status } says otherwise (a failed index is silent,
// a failed question embedding must fall back): a vector is as long as the
// database stores.
// The vector of a text depends on its length alone (see stubVector in support/app.ts).
// "Catch me up" has its own log under /__stub/catch-up/, told apart by its prompt.
// Usage: node tests/e2e/support/ai-stub.mjs <port>   (secret from E2E_AI_STUB_SECRET)
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 5180);
const secret = process.env.E2E_AI_STUB_SECRET;
if (!secret) throw new Error("E2E_AI_STUB_SECRET is required");

const channel = () => ({ config: { status: 200, reply: "Stub reply" }, requests: [] });
const recording = channel();
const chat = channel();
const scan = channel();
const index = channel();
const catchUp = channel();
/** The size of a stored vector (src/lib/recording-index EMBED_DIMENSIONS). */
const VECTOR_SIZE = 1024;
scan.config.reply = JSON.stringify({ items: [], hints: [] });
/** Ends the answers being held back. */
let held = [];

function release() {
  for (const end of held) end();
  held = [];
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : null);
      } catch (e) {
        reject(e);
      }
    });
  });
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/__stub/health") return send(res, 200, { ok: true });
    const control = /^\/__stub\/(chat\/|scan\/|index\/|catch-up\/)?(config|requests|release)$/.exec(req.url ?? "");
    if (control) {
      const target = { "chat/": chat, "scan/": scan, "index/": index, "catch-up/": catchUp }[control[1]] ?? recording;
      if (req.method === "GET" && control[2] === "requests") return send(res, 200, target.requests);
      if (req.method === "POST" && control[2] === "release") {
        release();
        return send(res, 200, {});
      }
      if (req.method === "POST" && control[2] === "config") {
        if (target === scan) {
          const added = await readJson(req);
          const found = JSON.parse(scan.config.reply);
          scan.config.reply = JSON.stringify({
            items: [...found.items, ...(added.items ?? [])],
            hints: [...found.hints, ...(added.hints ?? [])],
          });
          return send(res, 200, scan.config);
        }
        if (target === chat) release();
        target.config = { status: 200, reply: "Stub reply", ...(await readJson(req)) };
        target.requests = [];
        return send(res, 200, target.config);
      }
    }

    if (req.method !== "POST" || req.url !== "/") return send(res, 404, { error: "Not found" });
    if (req.headers.authorization !== `Bearer ${secret}`) return send(res, 401, { error: "Unauthorized" });

    const body = await readJson(req);
    if (body?.embed) {
      index.requests.push({ userId: req.headers["x-crab-user-id"], ...body });
      if (index.config.status !== 200) return send(res, index.config.status, { error: "stubbed failure" });
      // Different texts get different vectors, as a real model's would.
      const vectors = body.embed.texts.map((text) => Array.from({ length: VECTOR_SIZE }, (_, i) => Math.sin(i + text.length) / 10));
      return send(res, 200, { vectors });
    }
    const { config, requests } = Array.isArray(body?.sources) ? chat : body?.scan ? scan : body?.message?.startsWith("I lost track of this lecture") ? catchUp : recording;
    requests.push({ userId: req.headers["x-crab-user-id"], ...body });
    if (config.status !== 200) return send(res, config.status, { error: "stubbed failure" });
    if (body?.stream) {
      // Like the real worker: the answer as a text stream, in a few pieces.
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      const mid = Math.ceil(config.reply.length / 2);
      res.write(config.reply.slice(0, mid));
      const end = () => res.end(config.reply.slice(mid));
      return config.hold ? held.push(end) : setTimeout(end, 20);
    }
    return send(res, 200, { response: config.reply });
  } catch (e) {
    return send(res, 500, { error: String(e) });
  }
}).listen(port, "127.0.0.1", () => console.log(`AI stub on http://127.0.0.1:${port}`));
