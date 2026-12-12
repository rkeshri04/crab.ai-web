import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseChatStream } from "@/lib/chat-stream";

const getCurrentUser = vi.fn();
const rpc = vi.fn();
const messages = vi.fn();
/** What the Planner's tables answer; a test replaces what it needs. */
let tables: Record<string, { data: unknown; error: unknown }>;
/** A query on one of them: every filter returns it again, and awaiting it gives the answer. */
const query = (table: string) => {
  const builder: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(tables[table]) };
  for (const method of ["select", "neq", "or", "order", "limit", "is", "in"]) builder[method] = () => builder;
  return builder;
};

vi.mock("server-only", () => ({}));
const after = vi.fn();
vi.mock("next/server", async (original) => ({ ...(await original()), after }));
const indexMissingRecordings = vi.fn();
vi.mock("@/server/recording-index", () => ({ indexMissingRecordings }));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc,
    from: (table: string) =>
      table === "chat_messages" ? { select: () => ({ eq: () => ({ order: () => ({ limit: messages }) }) }) } : query(table),
  }),
}));
const { POST } = await import("@/app/api/chat/route");

const USER = "a1000000-0000-4000-8000-000000000001";
const CHAT = "b2000000-0000-4000-8000-000000000002";
const TOKEN = "c3000000-0000-4000-8000-000000000003";
const RECORDING = "d4000000-0000-4000-8000-000000000004";
const FOLDER = "e5000000-0000-4000-8000-000000000005";
const SECRET = "s".repeat(40);
const URL_ = "https://app.test/api/chat";

const listed = {
  total: 1,
  recordings: [
    { id: RECORDING, title: "Cells", path: ["Biology"], created_at: "2026-10-01T10:00:00Z", duration: 60, language: "en", chars: 10, summary_chars: 0 },
  ],
};

/** What each database function answers; a test replaces what it needs. */
let database: Record<string, { data: unknown; error: unknown }>;
/** The calls to finish_chat_answer, which stores an answer or releases the claim. */
const finished = () => rpc.mock.calls.filter(([name]) => name === "finish_chat_answer").map(([, args]) => args);
const released = [{ p_chat_id: CHAT, p_token: TOKEN, p_content: "" }];

const model = vi.fn<typeof fetch>();
const sentToWorker = () => JSON.parse(model.mock.calls[0][1]?.body as string);

function textStream(...pieces: string[]) {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pieces) c.enqueue(new TextEncoder().encode(p));
      c.close();
    },
  });
}

function ask({ body = { chatId: CHAT } as unknown, headers = {} as Record<string, string>, signal = undefined as AbortSignal | undefined } = {}) {
  return POST(
    new Request(URL_, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal }),
  );
}

beforeEach(() => {
  vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
  vi.stubEnv("CRAB_AI_WORKER_SECRET", SECRET);
  vi.stubGlobal("fetch", model);
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: USER });
  database = {
    claim_chat_answer: { data: TOKEN, error: null },
    finish_chat_answer: { data: true, error: null },
    get_chat_sources: { data: listed, error: null },
    get_chat_texts: { data: [{ id: RECORDING, head: "atp is energy", tail: "", cut: false }], error: null },
  };
  rpc.mockImplementation(async (name: string) => database[name]);
  tables = { planner_items: { data: [], error: null }, folders: { data: [], error: null }, recordings: { data: [], error: null } };
  // Newest first, as the route asks for them.
  messages.mockResolvedValue({
    data: [
      { role: "user", content: "And ATP?", mentions: [] },
      { role: "assistant", content: "A cell is small.", mentions: [] },
      { role: "user", content: "What is a cell?", mentions: [] },
    ],
    error: null,
  });
  model.mockImplementation(async () => new Response(textStream("ATP is ", "energy [1].")));
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/chat", () => {
  it.each([
    ["another origin", { headers: { Origin: "https://evil.test" } }, 403],
    ["a form post", { headers: { "Content-Type": "text/plain" } }, 415],
    ["a bad chat id", { body: { chatId: "x" } }, 400],
    ["a huge body", { body: { chatId: CHAT, padding: "x".repeat(20_000) } }, 413],
  ])("refuses %s before claiming anything", async (_, options, status) => {
    expect((await ask(options)).status).toBe(status);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a signed-out caller", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await ask()).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["P0002", 404, /no longer exists/],
    ["QU001", 429, /today's answers.*midnight UTC/],
    ["QU002", 429, /all users.*midnight UTC/],
    ["CH002", 409, /already being written/],
    ["CH003", 409, /no question/],
  ])("explains a refused claim (%s) without calling the model", async (code, status, message) => {
    database.claim_chat_answer = { data: null, error: { code } };
    const res = await ask();
    expect(res.status).toBe(status);
    expect((await res.json()).error).toMatch(message);
    expect(model).not.toHaveBeenCalled();
    expect(finished()).toEqual([]);
  });

  it("sends the question with the lectures and history it read, and stores the answer", async () => {
    const res = await ask({ body: { chatId: CHAT, today: "2026-10-05", message: "ignored", sources: ["ignored"], planner: "ignored" } });
    expect(res.status).toBe(200);
    const context = { used: 1, shortened: 0, leftOut: 0, sources: { 1: RECORDING } };
    expect(parseChatStream(await res.text())).toEqual({ header: { token: TOKEN, context }, text: "ATP is energy [1].", error: null });

    expect(rpc).toHaveBeenCalledWith("get_chat_sources", { p_folder_ids: [], p_recording_ids: [] });
    expect(sentToWorker()).toEqual({
      sources: [{ ref: 1, title: "Cells", folder: "Home / Biology", date: "2026-10-01", text: "atp is energy" }],
      catalog: "Lectures covered: 1.\n- Cells | Home / Biology | 2026-10-01 | 1:00",
      planner: "Today is Monday, 2026-10-05.\nItems dated before 2026-09-21 are not listed.\nNo items.",
      history: [
        { role: "user", message: "What is a cell?" },
        { role: "assistant", message: "A cell is small." },
      ],
      message: "And ATP?",
      sessionId: CHAT,
      stream: true,
    });
    expect(finished()).toEqual([{ p_chat_id: CHAT, p_token: TOKEN, p_content: "ATP is energy [1].", p_status: "complete", p_context: context }]);
  });

  const item = (fields: object) => ({
    type: "exam",
    title: "Midterm",
    due_date: "2026-10-09",
    due_time: null,
    date_words: null,
    notes: "private note",
    status: "confirmed",
    done_at: null,
    folder_id: null,
    recording_id: null,
    quote: null,
    proposed: null,
    recordings: null,
    ...fields,
  });
  const lecture = { title: "Cells", folder_id: FOLDER, created_at: "2026-10-01T10:00:00Z", deleted_at: null };

  it("sends the Planner it read, with each item's course and the date change waiting on it", async () => {
    tables.folders = { data: [{ id: FOLDER, name: "Biology", parent_id: null, created_at: "", updated_at: "" }], error: null };
    tables.recordings = { data: [{ id: RECORDING, title: "Cells", deleted_at: null }], error: null };
    tables.planner_items = {
      data: [
        item({ id: "1", recording_id: RECORDING, recordings: lecture, proposed: { due_date: "2026-10-16", recording_id: RECORDING } }),
        item({ id: "2", title: "Hidden", status: "suggested", recording_id: RECORDING, recordings: { ...lecture, deleted_at: "2026-10-02T00:00:00Z" } }),
      ],
      error: null,
    };
    await (await ask({ body: { chatId: CHAT, today: "2026-10-05" } })).text();
    const { planner } = sentToWorker();
    expect(planner).toContain("- Fri 2026-10-09 | Exam | Midterm | Home / Biology | a later lecture gave Fri 2026-10-16 instead");
    expect(planner).not.toContain("Hidden");
    expect(planner).not.toContain("private note");
  });

  it.each([
    ["none", undefined],
    ["a bad one", "next week"],
  ])("goes by the server's date when the browser sends %s", async (_, today) => {
    vi.useFakeTimers({ now: new Date("2026-10-07T12:00:00Z"), toFake: ["Date"] });
    await (await ask({ body: { chatId: CHAT, today } })).text();
    vi.useRealTimers();
    expect(sentToWorker().planner).toContain("Today is Wednesday, 2026-10-07.");
  });

  it.each(["planner_items", "folders"])("releases the claim when %s can't be read", async (table) => {
    tables[table] = { data: null, error: { code: "XX000" } };
    expect((await ask()).status).toBe(500);
    expect(model).not.toHaveBeenCalled();
    expect(finished()).toEqual(released);
  });

  it("limits the lectures to what the question mentions", async () => {
    messages.mockResolvedValue({
      data: [{ role: "user", content: "Q", mentions: [{ type: "folder", id: FOLDER, name: "Bio" }, { type: "recording", id: RECORDING, name: "Cells" }] }],
      error: null,
    });
    await (await ask()).text();
    expect(rpc).toHaveBeenCalledWith("get_chat_sources", { p_folder_ids: [FOLDER], p_recording_ids: [RECORDING] });
  });

  it("says when the mentions cover nothing any more, and never widens to everything", async () => {
    messages.mockResolvedValue({ data: [{ role: "user", content: "Q", mentions: [{ type: "folder", id: FOLDER, name: "Bio" }] }], error: null });
    database.get_chat_sources = { data: { total: 0, recordings: [] }, error: null };
    const res = await ask();
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/no recordings in what you mentioned/);
    expect(model).not.toHaveBeenCalled();
    expect(finished()).toEqual(released);
  });

  it("answers with an empty library", async () => {
    database.get_chat_sources = { data: { total: 0, recordings: [] }, error: null };
    await (await ask()).text();
    expect(sentToWorker()).toMatchObject({ sources: [], catalog: "There are no lectures yet." });
    expect(rpc).not.toHaveBeenCalledWith("get_chat_texts", expect.anything());
  });

  it.each([
    ["the messages can't be read", () => messages.mockResolvedValue({ data: null, error: { message: "down" } })],
    ["the mentions are malformed", () => messages.mockResolvedValue({ data: [{ role: "user", content: "Q", mentions: "all" }], error: null })],
    ["the lectures can't be listed", () => (database.get_chat_sources = { data: null, error: { message: "down" } })],
    ["the text can't be read", () => (database.get_chat_texts = { data: null, error: { message: "down" } })],
  ])("releases the claim when %s", async (_, arrange) => {
    arrange();
    expect((await ask()).status).toBe(500);
    expect(model).not.toHaveBeenCalled();
    expect(finished()).toEqual(released);
  });

  it("indexes earlier recordings only after an answer has started, so it never competes with the answer", async () => {
    expect((await ask()).status).toBe(200);
    expect(after).toHaveBeenCalledTimes(1);
    expect(indexMissingRecordings).not.toHaveBeenCalled();
    await after.mock.calls[0][0]();
    expect(indexMissingRecordings).toHaveBeenCalledWith(expect.anything(), USER);
  });

  it("indexes nothing when no answer starts", async () => {
    model.mockResolvedValue(new Response("{}", { status: 429 }));
    await ask();
    expect(after).not.toHaveBeenCalled();
  });

  it("releases the claim when the worker fails", async () => {
    model.mockResolvedValue(new Response("{}", { status: 429 }));
    expect((await ask()).status).toBe(429);
    expect(finished()).toEqual(released);
  });

  it("releases the claim, and stores nothing, when the answer breaks off", async () => {
    let pulls = 0;
    model.mockResolvedValue(
      new Response(
        new ReadableStream({
          pull(c) {
            if (pulls++ === 0) c.enqueue(new TextEncoder().encode("Half"));
            else c.error(new Error("cut"));
          },
        }),
      ),
    );
    const { text, error } = parseChatStream(await (await ask()).text());
    expect(text).toBe("Half");
    expect(error).toBe("The answer was interrupted. Please try again.");
    expect(finished()).toEqual(released);
  });

  it("says when the answer couldn't be saved", async () => {
    database.finish_chat_answer = { data: null, error: { code: "XX000" } };
    const { text, error } = parseChatStream(await (await ask()).text());
    expect(text).toBe("ATP is energy [1].");
    expect(error).toBe("Couldn't save this answer.");
  });

  it("releases the claim when the caller leaves before the answer starts", async () => {
    const leave = new AbortController();
    model.mockImplementation(
      (_, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          leave.abort();
        }),
    );
    await ask({ signal: leave.signal });
    expect(finished()).toEqual(released);
  });

  it("leaves the claim to Stop when the caller leaves mid-answer", async () => {
    const cancelled = vi.fn();
    model.mockResolvedValue(new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode("Half")), cancel: cancelled })));
    const reader = (await ask()).body!.getReader();
    await reader.read(); // the header
    await reader.read(); // "Half"
    await reader.cancel();
    expect(cancelled).toHaveBeenCalled();
    expect(finished()).toEqual([]);
  });
});
