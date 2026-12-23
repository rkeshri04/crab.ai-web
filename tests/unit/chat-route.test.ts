import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseChatStream } from "@/lib/chat/chat-stream";

const getCurrentUser = vi.fn();
const rpc = vi.fn();
const messages = vi.fn();
/** What the Planner's tables answer; a test replaces what it needs. */
let tables: Record<string, { data: unknown; error: unknown }>;
/** A query on one of them: every filter returns it again, and awaiting it gives the answer. */
const query = (table: string) => {
  const builder: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(tables[table]) };
  for (const method of ["select", "neq", "or", "order", "limit", "is", "in", "range"]) builder[method] = () => builder;
  return builder;
};

vi.mock("server-only", () => ({}));
const after = vi.fn();
vi.mock("next/server", async (original) => ({ ...(await original()), after }));
const indexMissingRecordings = vi.fn();
vi.mock("@/server/write-recording-index", () => ({ indexMissingRecordings }));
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
  tables = { recording_marks: { data: [], error: null }, planner_items: { data: [], error: null }, folders: { data: [], error: null }, recordings: { data: [], error: null } };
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
    ["QU001", 429, /today's answers.*resets in/],
    ["QU002", 429, /all users.*resets in/],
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
      marks: "No moments are marked in the sources given with their text.",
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

  it("sends the marks of the lectures whose text it sends", async () => {
    database.get_chat_texts = { data: [{ id: RECORDING, head: "[0:00] atp [0:31] is energy", tail: "", cut: false }], error: null };
    tables.recording_marks = { data: [{ recording_id: RECORDING, at_seconds: 40 }], error: null };
    await (await ask()).text();
    expect(sentToWorker().marks).toBe("Sources with marked moments: 1.\n- Source 1: 1 mark, in the paragraphs at [1 @ 0:31]");
  });

  it("still answers when the marks can't be read, and tells the model", async () => {
    tables.recording_marks = { data: null, error: { code: "57014" } };
    const res = await ask();
    expect(res.status).toBe(200);
    expect(parseChatStream(await res.text()).text).toBe("ATP is energy [1].");
    expect(sentToWorker().marks).toMatch(/couldn't be read/);
  });

  describe("choosing lectures by the question", () => {
    const NEW = "11111111-1111-4111-8111-111111111111";
    const MIDDLE = "22222222-2222-4222-8222-222222222222";
    const OLD = "33333333-3333-4333-8333-333333333333";
    const lectureOf = (id: string, title: string, created_at: string) => ({ id, title, path: [], created_at, duration: 60, language: "en", chars: 3_000, summary_chars: 0 });
    const vector = (at: number) => Array.from({ length: 1_024 }, (_, i) => (i === at ? 1 : 0));

    /** The ids whose text was read, in the order asked for. */
    const read = () => (rpc.mock.calls.find(([name]) => name === "get_chat_texts")?.[1].p_requests ?? []).map((r: { id: string }) => r.id);
    const embeds = () => model.mock.calls.map(([, init]) => JSON.parse(init?.body as string)).filter((body) => body.embed);
    const sentTitles = () => (JSON.parse(model.mock.calls.at(-1)![1]?.body as string).sources as { title: string }[]).map((s) => s.title);

    beforeEach(() => {
      // Three lectures that don't fit together, but any one does.
      vi.stubEnv("CRAB_CHAT_BUDGET", "26000");
      database.get_chat_sources = {
        data: { total: 3, recordings: [lectureOf(NEW, "New", "2026-10-03T10:00:00Z"), lectureOf(MIDDLE, "Middle", "2026-10-02T10:00:00Z"), lectureOf(OLD, "Old", "2026-10-01T10:00:00Z")] },
        error: null,
      };
      // The old lecture is the one nearest the question.
      database.rank_chat_sources = {
        data: [
          { id: NEW, passage: 0.8 },
          { id: MIDDLE, passage: 0.7 },
          { id: OLD, passage: 0.1 },
        ],
        error: null,
      };
      rpc.mockImplementation(async (name: string, args: { p_requests?: { id: string }[] }) =>
        name === "get_chat_texts"
          ? { data: args.p_requests!.map((r) => ({ id: r.id, head: `text of ${r.id}`, tail: "", cut: false })), error: null }
          : database[name],
      );
      model.mockImplementation(async (_url, init) =>
        JSON.parse(init?.body as string).embed
          ? Response.json({ vectors: JSON.parse(init?.body as string).embed.texts.map((_: string, i: number) => vector(i)) })
          : new Response(textStream("ok [1].")),
      );
    });

    const finishedContext = () => finished()[0]?.p_context;

    it("asks for the lectures with their times", async () => {
      await (await ask()).text();
      const { p_requests } = rpc.mock.calls.find(([name]) => name === "get_chat_texts")![1];
      expect(p_requests).toEqual([{ id: OLD, head: expect.any(Number), tail: expect.any(Number), timed: true }]);
    });

    it("sends the lecture nearest the question whole, instead of the newest", async () => {
      await (await ask()).text();
      expect(read()).toEqual([OLD]);
      expect(sentTitles()).toEqual(["Old"]);
      expect(finishedContext()).toEqual({ used: 1, shortened: 0, leftOut: 2, routed: true, sources: { 1: OLD } });
      expect(embeds()).toHaveLength(1);
      expect(rpc).toHaveBeenCalledWith("rank_chat_sources", { p_query: expect.stringMatching(/^\[[-\d.e,]+\]$/), p_recording_ids: [NEW, MIDDLE, OLD] });
    });

    it("reads the question together with the one before it", async () => {
      await (await ask()).text();
      expect(embeds()[0].embed.texts).toEqual(["And ATP?", "What is a cell?"]);
    });

    it("keeps the lectures the previous answer used, so a follow-up has them", async () => {
      messages.mockResolvedValue({
        data: [
          { role: "user", content: "And ATP?", mentions: [], context: null },
          { role: "assistant", content: "A cell is small.", mentions: [], context: { used: 1, shortened: 0, leftOut: 2, sources: { 1: NEW } } },
          { role: "user", content: "What is a cell?", mentions: [] },
        ],
        error: null,
      });
      await (await ask()).text();
      // The previous lecture comes first, and the nearest no longer fits beside it.
      expect(read()).toEqual([NEW]);
    });

    it("ignores a stored report that doesn't parse", async () => {
      messages.mockResolvedValue({
        data: [
          { role: "user", content: "And ATP?", mentions: [] },
          { role: "assistant", content: "A cell is small.", mentions: [], context: { sources: "nonsense" } },
          { role: "user", content: "What is a cell?", mentions: [] },
        ],
        error: null,
      });
      expect((await ask()).status).toBe(200);
      expect(read()).toEqual([OLD]);
    });

    it("never ranks a question that mentions something", async () => {
      messages.mockResolvedValue({ data: [{ role: "user", content: "Q", mentions: [{ type: "recording", id: MIDDLE, name: "Middle" }] }], error: null });
      await (await ask()).text();
      expect(embeds()).toEqual([]);
      expect(rpc).not.toHaveBeenCalledWith("rank_chat_sources", expect.anything());
    });

    it("doesn't rank when everything fits", async () => {
      vi.stubEnv("CRAB_CHAT_BUDGET", "");
      await (await ask()).text();
      expect(embeds()).toEqual([]);
      expect(read()).toEqual([OLD, MIDDLE, NEW]);
      expect(finishedContext()).not.toHaveProperty("routed");
    });

    it("sends the newest lectures and embeds nothing when routing is switched off", async () => {
      vi.stubEnv("disable_lecture_routing", "TRUE");
      await (await ask()).text();
      expect(embeds()).toEqual([]);
      expect(rpc).not.toHaveBeenCalledWith("rank_chat_sources", expect.anything());
      expect(read()).toEqual([MIDDLE, NEW]);
      expect(finishedContext()).not.toHaveProperty("routed");
    });

    it.each([
      ["the embedding fails", () => model.mockImplementation(async (_url, init) => (JSON.parse(init?.body as string).embed ? new Response("no", { status: 500 }) : new Response(textStream("ok [1].")))) ],
      ["the vectors are the wrong size", () => model.mockImplementation(async (_url, init) => (JSON.parse(init?.body as string).embed ? Response.json({ vectors: [[1, 2]] }) : new Response(textStream("ok [1].")))) ],
      ["the ranking fails", () => (database.rank_chat_sources = { data: null, error: { code: "XX000" } })],
      ["nothing is indexed yet", () => (database.rank_chat_sources = { data: [], error: null })],
    ])("falls back to the newest lectures, and still answers, when %s", async (_, breakIt) => {
      breakIt();
      const res = await ask();
      expect(res.status).toBe(200);
      await res.text();
      // Today's choice: the newest two, which share the room, and never the old one.
      expect(read()).toEqual([MIDDLE, NEW]);
      expect(finishedContext()).not.toHaveProperty("routed");
      expect(finishedContext().sources).toEqual({ 1: MIDDLE, 2: NEW });
    });

    it("logs only a code when the ranking fails", async () => {
      database.rank_chat_sources = { data: null, error: { code: "XX000", message: "a sentence of a lecture" } };
      await (await ask()).text();
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("a sentence of a lecture");
    });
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
