// Stand-in for the Cloudflare AI worker during E2E runs.
// The Next server calls it exactly like the real worker (POST /, Bearer secret,
// X-Crab-User-Id). Tests control it over HTTP (see stubAi in app.ts):
//   POST /__stub/config  { status, reply }   sets the next answers, clears the log
//   GET  /__stub/requests                    what the server sent so far
// Usage: node tests/e2e/support/ai-stub.mjs <port>   (secret from E2E_AI_STUB_SECRET)
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 5180);
const secret = process.env.E2E_AI_STUB_SECRET;
if (!secret) throw new Error("E2E_AI_STUB_SECRET is required");

let config = { status: 200, reply: "Stub reply" };
let requests = [];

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
    if (req.method === "POST" && req.url === "/__stub/config") {
      config = { status: 200, reply: "Stub reply", ...(await readJson(req)) };
      requests = [];
      return send(res, 200, config);
    }
    if (req.method === "GET" && req.url === "/__stub/requests") return send(res, 200, requests);

    if (req.method !== "POST" || req.url !== "/") return send(res, 404, { error: "Not found" });
    if (req.headers.authorization !== `Bearer ${secret}`) return send(res, 401, { error: "Unauthorized" });

    const body = await readJson(req);
    requests.push({ userId: req.headers["x-crab-user-id"], ...body });
    if (config.status !== 200) return send(res, config.status, { error: "stubbed failure" });
    if (body?.stream) {
      // Like the real worker: the answer as a text stream, in a few pieces.
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      const mid = Math.ceil(config.reply.length / 2);
      res.write(config.reply.slice(0, mid));
      return setTimeout(() => res.end(config.reply.slice(mid)), 20);
    }
    return send(res, 200, { response: config.reply });
  } catch (e) {
    return send(res, 500, { error: String(e) });
  }
}).listen(port, "127.0.0.1", () => console.log(`AI stub on http://127.0.0.1:${port}`));
