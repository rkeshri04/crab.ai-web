import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const getAiContext = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
const single = vi.fn();
const query = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), insert: vi.fn(), maybeSingle, single };
const supabase = { rpc, from: () => query };

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original()), after: vi.fn() }));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/server/queries", () => ({ getAiContext }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => supabase }));
const { POST } = await import("@/app/api/ai/chat/route");
const { pregenerateSummary } = await import("@/server/summary");
const { createRecording } = await import("@/server/actions/recordings");

const USER = "a1000000-0000-4000-8000-000000000001";
const RECORDING = "d4000000-0000-4000-8000-000000000004";

const model = vi.fn<typeof fetch>();
const counted = () => rpc.mock.calls.filter(([name]) => name === "consume_quota").map(([, args]) => args.p_metric);
const saved = () => rpc.mock.calls.filter(([name]) => name === "append_ai_messages").map(([, args]) => args);
const refuse = (error: object) => rpc.mockImplementation(async (name: string) => ({ data: null, error: name === "consume_quota" ? error : null }));

function ask(body: object = { recordingId: RECORDING, message: "What is ATP?" }) {
  return POST(
    new Request("https://app.test/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}
const summarize = () => ask({ recordingId: RECORDING, message: "Summarize this transcript", action: "summarize" });

beforeEach(() => {
  vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
  vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", model);
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: USER });
  getAiContext.mockResolvedValue({ transcript: "atp is energy", summary: null, marks: [], messages: [] });
  rpc.mockResolvedValue({ data: null, error: null });
  for (const method of [query.select, query.eq, query.is, query.insert]) method.mockReturnValue(query);
  model.mockImplementation(async () => new Response("An answer."));
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/ai/chat limits", () => {
  it.each([
    ["a question", ask, "recording_answers"],
    ["a summary", summarize, "summaries"],
  ])("counts %s before asking the model", async (_, run, metric) => {
    model.mockImplementation(async () => {
      expect(counted()).toEqual([metric]);
      return new Response("An answer.");
    });
    expect(await (await run()).text()).toBe("An answer.");
    expect(model).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the user's limit", { code: "QU001", details: "day" }, 429, /questions about recordings.*resets in/],
    ["the app's limit", { code: "QU002" }, 429, /for all users/],
    ["a failed count", { code: "XX000" }, 500, /Couldn't reach the AI assistant/],
  ])("never reaches the model past %s", async (_, error, status, message) => {
    refuse(error);
    const res = await ask();
    expect(res.status).toBe(status);
    expect((await res.json()).error).toMatch(message);
    expect(model).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it("gives a stored summary for free", async () => {
    getAiContext.mockResolvedValue({ transcript: "atp", summary: "Stored.", messages: [] });
    expect(await (await summarize()).text()).toBe("Stored.");
    expect(counted()).toEqual([]);
  });

  it("doesn't count what it answers without the model", async () => {
    getAiContext.mockResolvedValue({ transcript: " ", summary: null, messages: [] });
    await (await ask()).text();
    expect(counted()).toEqual([]);
  });

  it("doesn't count a recording that isn't there", async () => {
    getAiContext.mockResolvedValue(null);
    expect((await ask()).status).toBe(404);
    expect(counted()).toEqual([]);
  });
});

describe("POST /api/ai/chat times", () => {
  const body = () => JSON.parse(model.mock.calls[0][1]?.body as string);
  const sent = () => body().transcript;
  const context = { transcript: "atp is energy", timedTranscript: "[0:00] atp is [0:31] energy", summary: null, marks: [40], messages: [] };

  it("sends a question the times", async () => {
    getAiContext.mockResolvedValue(context);
    await (await ask()).text();
    expect(sent()).toBe(context.timedTranscript);
  });

  it.each([
    [[40], "1 mark, in the paragraphs at [0:31]"],
    [[], "No moments are marked in this recording."],
    [null, "The student's marks couldn't be read, so it isn't known whether there are any."],
  ])("sends a question the marks (%j)", async (marks, text) => {
    getAiContext.mockResolvedValue({ ...context, marks });
    expect(await (await ask()).text()).toBe("An answer.");
    expect(body().marks).toBe(text);
  });

  it("makes a summary from the text without them", async () => {
    getAiContext.mockResolvedValue(context);
    await (await summarize()).text();
    expect(sent()).toBe(context.transcript);
    expect(body()).not.toHaveProperty("marks");
  });

  it("sends the plain text when there is no other", async () => {
    getAiContext.mockResolvedValue({ ...context, timedTranscript: null });
    await (await ask()).text();
    expect(sent()).toBe(context.transcript);
  });

  it("doesn't take times alone for a transcript", async () => {
    getAiContext.mockResolvedValue({ ...context, transcript: "", timedTranscript: "[0:00] " });
    expect(await (await ask()).text()).toMatch(/Content removed/);
    expect(model).not.toHaveBeenCalled();
  });
});

describe("POST /api/ai/chat saving", () => {
  const earlier = [
    { role: "user", message: "What is a cell?" },
    { role: "assistant", message: "A cell is small." },
  ];

  it("adds only the new messages, but shows the model the earlier ones", async () => {
    getAiContext.mockResolvedValue({ transcript: "atp is energy", summary: null, messages: earlier });
    expect(await (await ask()).text()).toBe("An answer.");
    expect(JSON.parse(model.mock.calls[0][1]?.body as string).history).toEqual(earlier);
    expect(saved()).toEqual([
      {
        p_recording_id: RECORDING,
        p_messages: [
          { role: "user", message: "What is ATP?" },
          { role: "assistant", message: "An answer." },
        ],
      },
    ]);
  });

  it("says so when the answer couldn't be saved", async () => {
    rpc.mockImplementation(async (name: string) => ({ data: null, error: name === "append_ai_messages" ? { code: "XX000" } : null }));
    expect(await (await ask()).text()).toBe("An answer.\u001eCouldn't save this conversation.");
  });

  it("neither counts, asks nor saves when the conversation can't be read", async () => {
    getAiContext.mockRejectedValue(new Error("Failed to load the AI conversation"));
    const res = await ask();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Try again/);
    expect(model).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("pregenerateSummary", () => {
  const run = () => pregenerateSummary(supabase as never, USER, RECORDING);
  beforeEach(() => {
    maybeSingle.mockResolvedValueOnce({ data: { id: RECORDING }, error: null });
    maybeSingle.mockResolvedValueOnce({ data: { timed_transcript: "[0:00] atp is [0:31] energy", summary: null }, error: null });
  });

  it("counts a summary and stores it", async () => {
    await run();
    expect(counted()).toEqual(["summaries"]);
    expect(rpc).toHaveBeenCalledWith("save_recording_summary", { p_recording_id: RECORDING, p_summary: "An answer." });
  });

  it.each([{ code: "QU001", details: "day" }, { code: "QU002" }])("is skipped quietly when refused ($code)", async (error) => {
    refuse(error);
    await run();
    expect(model).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("createRecording limits", () => {
  const create = () => createRecording({ title: "Lecture", language: "en", folderId: null });

  it.each([
    ["day", /today's recordings.*resets in/],
    ["month", /this month's recordings.*resets in/],
  ])("explains a used-up %s", async (details, message) => {
    single.mockResolvedValue({ data: null, error: { code: "QU001", details } });
    expect((await create()).error).toMatch(message);
  });
});
