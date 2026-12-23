import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const after = vi.fn();
vi.mock("next/server", async (original) => ({ ...(await original()), after }));
const getCurrentUser = vi.fn();
vi.mock("@/server/auth", () => ({ getCurrentUser }));

const USER = "a1000000-0000-4000-8000-000000000001";
const RECORDING = "d4000000-0000-4000-8000-000000000004";
const FOLDER = "c3000000-0000-4000-8000-000000000003";
const TEXT = "Remember the midterm is Friday next week. Chapter three will be on the exam.";

/** What each table answers; every query of it ends the same way. */
let tables: Record<string, { data: unknown; error: unknown }>;
const rpc = vi.fn();
function from(table: string) {
  const query: Record<string, unknown> = {};
  for (const method of ["select", "eq", "is", "in", "or", "order", "limit", "range"]) query[method] = () => query;
  query.single = query.maybeSingle = async () => tables[table];
  query.then = (resolve: (value: unknown) => unknown) => resolve(tables[table]);
  return query;
}
const supabase = { rpc, from };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => supabase }));

const { scanRecording } = await import("@/server/planner-scan");
const { finalizeRecording } = await import("@/server/actions/recordings");

const model = vi.fn<typeof fetch>();
const modelSays = (answer: object) => model.mockImplementation(async () => Response.json({ response: JSON.stringify(answer) }));
const sent = () => JSON.parse(model.mock.calls[0][1]?.body as string);
const finished = () => rpc.mock.calls.filter(([name]) => name === "finish_planner_scan").map(([, args]) => args);
const refuse = (name: string, error: object) => rpc.mockImplementation(async (called: string) => ({ data: null, error: called === name ? error : null }));
const scan = (timeZone = "America/New_York") => scanRecording(supabase as never, USER, RECORDING, timeZone);

const midterm = {
  type: "exam",
  title: "Midterm",
  quote: "the midterm is Friday next week",
  dateWords: "Friday next week",
  when: { kind: "weekday", weekday: "friday", week: "next_week" },
  time: null,
  sameAs: null,
};
const hint = { text: "Chapter 3 is examined", quote: "Chapter three will be on the exam" };

beforeEach(() => {
  vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
  vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
  vi.stubGlobal("fetch", model);
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: USER });
  rpc.mockResolvedValue({ data: null, error: null });
  tables = {
    // Wednesday evening in New York, already Thursday in Tokyo.
    recordings: { data: { id: RECORDING, created_at: "2026-10-07T23:00:00+00:00", folder_id: FOLDER }, error: null },
    recording_ai: { data: { timed_transcript: `[0:00] ${TEXT.replace(". ", ". [0:31] ")}` }, error: null },
    planner_items: { data: [], error: null },
    folders: { data: [{ id: FOLDER, name: "Biology" }], error: null },
  };
  modelSays({ items: [midterm], hints: [hint] });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scanRecording", () => {
  it("claims before asking the model, and stores what it found", async () => {
    model.mockImplementation(async () => {
      expect(rpc).toHaveBeenCalledWith("claim_planner_scan", { p_recording_id: RECORDING });
      return Response.json({ response: JSON.stringify({ items: [midterm], hints: [hint] }) });
    });
    expect(await scan()).toBeNull();
    expect(sent()).toEqual({ scan: { text: TEXT, lectureDate: "2026-10-07", upcoming: [] }, sessionId: RECORDING });
    expect(finished()).toEqual([
      {
        p_recording_id: RECORDING,
        p_items: [
          { type: "exam", title: "Midterm", quote: midterm.quote, date_words: "Friday next week", due_date: "2026-10-16", due_time: null },
        ],
        p_hints: [hint],
        p_proposals: [],
      },
    ]);
  });

  it("counts the lecture's date on the user's clock", async () => {
    await scan("Asia/Tokyo");
    expect(sent().scan.lectureDate).toBe("2026-10-08");
  });

  it("shows the model the user's items, and proposes a date it moves", async () => {
    tables.planner_items.data = [
      {
        id: "item-1",
        type: "exam",
        title: "Midterm",
        due_date: "2026-10-09",
        due_time: null,
        status: "confirmed",
        folder_id: FOLDER,
        recording_id: null,
        quote: null,
        proposed: null,
        created_at: "2026-10-01T10:00:00+00:00",
        recordings: null,
      },
    ];
    modelSays({ items: [{ ...midterm, sameAs: 1 }], hints: [] });
    await scan();
    expect(sent().scan.upcoming).toEqual([{ type: "exam", title: "Midterm", course: "Biology", date: "2026-10-09" }]);
    expect(finished()[0]).toMatchObject({ p_items: [], p_proposals: [{ item_id: "item-1", due_date: "2026-10-16" }] });
  });

  it("filters the chunks when there is no filtered copy", async () => {
    tables.recording_ai.data = null;
    tables.chunks = { data: [{ chunk_index: 0, transcript: "raw words", start_time: 0, end_time: 5 }], error: null };
    rpc.mockImplementation(async (name: string) => ({ data: name === "filter_inappropriate_words" ? TEXT : null, error: null }));
    await scan();
    expect(sent().scan.text).toBe(TEXT);
  });

  it("marks a lecture without text as checked, without asking the model", async () => {
    tables.recording_ai.data = { timed_transcript: "[0:00]" };
    expect(await scan()).toBeNull();
    expect(model).not.toHaveBeenCalled();
    expect(finished()[0]).toMatchObject({ p_items: [] });
  });

  it.each([
    ["P0002", /no longer exists/],
    ["PL001", /isn't saved yet/],
    ["PL002", /already been checked/],
    ["PL003", /already being checked/],
    ["QU001", /lecture checks.*resets in/],
    ["QU002", /for all users/],
  ])("stops quietly when the claim is refused (%s)", async (code, message) => {
    refuse("claim_planner_scan", { code });
    expect((await scan())?.error).toMatch(message);
    expect(model).not.toHaveBeenCalled();
    expect(finished()).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ["the worker fails", () => model.mockResolvedValue(new Response("no", { status: 502 }))],
    ["the worker can't be reached", () => model.mockRejectedValue(new Error("offline"))],
    ["the reply isn't JSON", () => model.mockResolvedValue(new Response("<html>"))],
    ["the model's answer is no scan", () => model.mockResolvedValue(Response.json({ response: "Sorry!" }))],
    ["the items can't be read", () => (tables.planner_items = { data: null, error: { code: "XX000" } })],
  ])("releases the claim when %s", async (_, arrange) => {
    arrange();
    expect((await scan())?.error).toMatch(/Couldn't check the lecture/);
    expect(finished()).toEqual([{ p_recording_id: RECORDING }]);
  });

  it("releases the claim when the result can't be stored, logging no content", async () => {
    rpc.mockImplementation(async (name: string, args: { p_items?: unknown }) => ({
      data: null,
      error: name === "finish_planner_scan" && args.p_items ? { code: "23514", details: `Failing row: ${midterm.quote}` } : null,
    }));
    expect((await scan())?.error).toBeDefined();
    expect(finished().at(-1)).toEqual({ p_recording_id: RECORDING });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("midterm");
  });
});

describe("finalizeRecording and the scan", () => {
  const save = (timeZone?: string) => finalizeRecording({ recordingId: RECORDING, seconds: 60, chunks: [], timeZone });
  const runBackground = () => Promise.all(after.mock.calls.map(([job]) => job()));

  it("scans after saving, apart from the summary and the index", async () => {
    expect(await save("Asia/Tokyo")).toEqual({ data: null });
    expect(after).toHaveBeenCalledTimes(3);
    expect(rpc).not.toHaveBeenCalledWith("claim_planner_scan", expect.anything());
    await runBackground();
    expect(rpc).toHaveBeenCalledWith("claim_planner_scan", { p_recording_id: RECORDING });
  });

  it("saves all the same when the scan fails", async () => {
    model.mockRejectedValue(new Error("offline"));
    rpc.mockImplementation(async (name: string) => {
      if (name === "claim_planner_scan") throw new Error("database gone");
      return { data: null, error: null };
    });
    expect(await save("Asia/Tokyo")).toEqual({ data: null });
    await expect(runBackground()).resolves.toBeDefined();
  });

  it("leaves a recording unchecked rather than guess the time zone", async () => {
    expect(await save()).toEqual({ data: null });
    expect(after).toHaveBeenCalledTimes(2);
  });
});
