import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { weightedLength } from "@/lib/chat-context";
import {
  EMBED_DIMENSIONS,
  embedBatches,
  indexPassages,
  MAX_EMBED_TEXTS,
  MAX_EMBED_WEIGHT,
  MAX_INDEXED_PASSAGES,
  passageRows,
  vectorLiteral,
} from "@/lib/recording-index";

vi.mock("server-only", () => ({}));
const { askCardWorker, askEmbedWorker } = await import("@/server/ai");
const { indexMissingRecordings, indexRecording } = await import("@/server/recording-index");

const USER = "a1000000-0000-4000-8000-000000000001";
const RECORDING = "d4000000-0000-4000-8000-000000000004";
const OTHER = "d4000000-0000-4000-8000-000000000005";

const vector = (seed: number) => Array.from({ length: EMBED_DIMENSIONS }, (_, i) => (seed + i) / 10_000);

describe("embedBatches", () => {
  it("keeps order and stays within the worker's count", () => {
    const texts = Array.from({ length: MAX_EMBED_TEXTS * 2 + 1 }, (_, i) => `text ${i}`);
    const batches = embedBatches(texts);
    expect(batches.map((b) => b.length)).toEqual([MAX_EMBED_TEXTS, MAX_EMBED_TEXTS, 1]);
    expect(batches.flat()).toEqual(texts);
  });

  it("stays within the model's token limit, counting Japanese four times", () => {
    const english = "a".repeat(40_000);
    const japanese = "あ".repeat(10_000);
    const batches = embedBatches([english, english, english, japanese, japanese, japanese]);
    for (const batch of batches) expect(batch.reduce((sum, t) => sum + weightedLength(t), 0)).toBeLessThanOrEqual(MAX_EMBED_WEIGHT);
    expect(batches).toHaveLength(3);
  });

  it("sends a text that is alone over the limit by itself, and nothing for no texts", () => {
    expect(embedBatches(["a".repeat(MAX_EMBED_WEIGHT + 1), "b"])).toEqual([["a".repeat(MAX_EMBED_WEIGHT + 1)], ["b"]]);
    expect(embedBatches([])).toEqual([]);
  });
});

describe("indexPassages", () => {
  it("cuts a transcript and stops at what the database stores", () => {
    expect(indexPassages("Cells divide. ".repeat(200)).length).toBeGreaterThan(1);
    expect(indexPassages("x".repeat(1_000 * MAX_INDEXED_PASSAGES * 2))).toHaveLength(MAX_INDEXED_PASSAGES);
  });
});

describe("vectors for the database", () => {
  it("writes a halfvec literal with the digits a half float keeps", () => {
    expect(vectorLiteral([0.123456789, -1, 0])).toBe("[0.12346,-1,0]");
  });

  it("pairs each passage with its own vector and refuses a miscount", () => {
    const passages = [
      { seq: 0, start: 0, text: "a" },
      { seq: 1, start: 800, text: "b" },
    ];
    expect(passageRows(passages, [[0.5], [0.25]])).toEqual([
      { seq: 0, start: 0, embedding: [0.5] },
      { seq: 1, start: 800, embedding: [0.25] },
    ]);
    expect(() => passageRows(passages, [[0.5]])).toThrow();
  });
});

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

describe("the card and embed calls", () => {
  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("asks for a card without streaming, with the recording as its session", async () => {
    const fetchImpl = respond({ response: " Topic: cells " });
    expect(await askCardWorker({ userId: USER, recordingId: RECORDING, text: "t".repeat(700_000), fetchImpl })).toEqual({ card: "Topic: cells" });
    const body = JSON.parse(fetchImpl.mock.calls[0][1]?.body as string);
    expect(body).toEqual({ card: { text: "t".repeat(600_000) }, sessionId: RECORDING });
  });

  it.each([["a blank card", { response: "  " }], ["no card", {}]])("fails on %s", async (_, body) => {
    expect(await askCardWorker({ userId: USER, recordingId: RECORDING, text: "t", fetchImpl: respond(body) })).toMatchObject({ status: 502 });
  });

  it("reports a card the worker couldn't write", async () => {
    expect(await askCardWorker({ userId: USER, recordingId: RECORDING, text: "t", fetchImpl: respond({ error: "x" }, 502) })).toMatchObject({ status: 502 });
  });

  it("asks for vectors and hands them back", async () => {
    const vectors = [vector(1), vector(2)];
    const fetchImpl = respond({ vectors });
    expect(await askEmbedWorker({ userId: USER, texts: ["a", "b"], fetchImpl })).toEqual({ vectors });
    expect(JSON.parse(fetchImpl.mock.calls[0][1]?.body as string)).toEqual({ embed: { texts: ["a", "b"] } });
  });

  it.each([
    ["too few vectors", { vectors: [vector(1)] }],
    ["a vector of the wrong size", { vectors: [vector(1).slice(1), vector(2)] }],
    ["no vectors", {}],
  ])("refuses %s, which would rank the wrong lecture", async (_, body) => {
    expect(await askEmbedWorker({ userId: USER, texts: ["a", "b"], fetchImpl: respond(body) })).toMatchObject({ status: 502 });
  });
});

/** What each table answers; every query of it ends the same way. */
let tables: Record<string, { data: unknown; error: unknown }>;
const rpc = vi.fn();
const filters = vi.fn();
function from(table: string) {
  const query: Record<string, unknown> = {};
  for (const method of ["select", "eq", "is", "not", "order", "limit"]) {
    query[method] = (...args: unknown[]) => {
      filters(table, method, ...args);
      return query;
    };
  }
  query.maybeSingle = async () => tables[table];
  query.then = (resolve: (value: unknown) => unknown) => resolve(tables[table]);
  return query;
}
const supabase = { rpc, from } as never;

const model = vi.fn<typeof fetch>();
/** The worker: a card for a `card` body, a vector per text for an `embed` one. */
function workerWorks() {
  model.mockImplementation(async (_, init) => {
    const body = JSON.parse(init?.body as string);
    if (body.card) return Response.json({ response: "Topic: cells" });
    return Response.json({ vectors: body.embed.texts.map((_: string, i: number) => vector(i)) });
  });
}
const calls = (shape: "card" | "embed") => model.mock.calls.map(([, init]) => JSON.parse(init?.body as string)).filter((b) => shape in b);
const saved = () => rpc.mock.calls.filter(([name]) => name === "save_recording_index").map(([, args]) => args);
const TRANSCRIPT = "Cells divide by mitosis. ".repeat(100);

describe("indexRecording", () => {
  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    vi.stubGlobal("fetch", model);
    vi.spyOn(console, "error").mockImplementation(() => {});
    tables = {
      recordings: { data: { id: RECORDING }, error: null },
      recording_ai: { data: { clean_transcript: TRANSCRIPT, index_card: null }, error: null },
    };
    rpc.mockResolvedValue({ data: null, error: null });
    workerWorks();
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stores the card and one vector for every passage", async () => {
    expect(await indexRecording(supabase, USER, RECORDING)).toBe("indexed");
    const [args] = saved();
    const passages = indexPassages(TRANSCRIPT);
    expect(args).toMatchObject({ p_recording_id: RECORDING, p_card: "Topic: cells" });
    expect(args.p_card_embedding).toMatch(/^\[[-0-9.e,]+\]$/);
    expect(args.p_passages.map((p: { seq: number; start: number }) => [p.seq, p.start])).toEqual(passages.map((p) => [p.seq, p.start]));
    // The card is embedded with the passages, first, so the first vector is its own.
    expect(calls("embed")[0].embed.texts[0]).toBe("Topic: cells");
    expect(calls("embed")[0].embed.texts.slice(1)).toEqual(passages.map((p) => p.text));
  });

  it("sends a long lecture's passages in several calls, each within the worker's limit", async () => {
    tables.recording_ai = { data: { clean_transcript: "word ".repeat(120_000), index_card: null }, error: null };
    expect(await indexRecording(supabase, USER, RECORDING)).toBe("indexed");
    const sent = calls("embed");
    expect(sent.length).toBeGreaterThan(1);
    for (const { embed } of sent) {
      expect(embed.texts.length).toBeLessThanOrEqual(MAX_EMBED_TEXTS);
      expect(embed.texts.reduce((n: number, t: string) => n + weightedLength(t), 0)).toBeLessThanOrEqual(MAX_EMBED_WEIGHT);
    }
    expect(saved()[0].p_passages).toHaveLength(indexPassages("word ".repeat(120_000)).length);
  });

  it.each([
    ["in Trash or not theirs", () => (tables.recordings = { data: null, error: null })],
    ["without a filtered transcript", () => (tables.recording_ai = { data: { clean_transcript: null, index_card: null }, error: null })],
    ["with a blank transcript", () => (tables.recording_ai = { data: { clean_transcript: "  \n", index_card: null }, error: null })],
    ["not saved yet", () => (tables.recording_ai = { data: null, error: null })],
    ["already indexed", () => (tables.recording_ai = { data: { clean_transcript: TRANSCRIPT, index_card: "Topic" }, error: null })],
  ])("leaves a recording %s alone, without calling the model", async (_, arrange) => {
    arrange();
    expect(await indexRecording(supabase, USER, RECORDING)).toBe("skipped");
    expect(model).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  describe("when something fails, stores nothing and doesn't throw", () => {
    it.each([
      ["the card", () => model.mockImplementation(async () => Response.json({ error: "x" }, { status: 502 }))],
      ["the worker being unreachable", () => model.mockRejectedValue(new Error("offline"))],
      [
        "the embedding",
        () =>
          model.mockImplementation(async (_, init) =>
            JSON.parse(init?.body as string).card ? Response.json({ response: "Topic" }) : Response.json({ error: "x" }, { status: 502 }),
          ),
      ],
      ["the database failing to read", () => (tables.recording_ai = { data: null, error: { code: "XX000" } })],
    ])("%s", async (_, arrange) => {
      arrange();
      expect(await indexRecording(supabase, USER, RECORDING)).toBe("failed");
      expect(saved()).toEqual([]);
    });

    it("the database refusing the index", async () => {
      rpc.mockResolvedValue({ data: null, error: { code: "P0002" } });
      expect(await indexRecording(supabase, USER, RECORDING)).toBe("failed");
    });

    it("without embedding when the card failed", async () => {
      model.mockImplementation(async () => Response.json({ error: "x" }, { status: 502 }));
      await indexRecording(supabase, USER, RECORDING);
      expect(calls("embed")).toEqual([]);
    });

    it("without logging a sentence of the lecture", async () => {
      rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Cells divide by mitosis", details: "Cells divide" } });
      await indexRecording(supabase, USER, RECORDING);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("mitosis");
    });
  });
});

describe("indexMissingRecordings", () => {
  const candidates = (...ids: string[]) => (tables.recordings = { data: ids.map((id) => ({ id })), error: null });

  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    vi.stubGlobal("fetch", model);
    vi.spyOn(console, "error").mockImplementation(() => {});
    tables = { recordings: { data: [], error: null }, recording_ai: { data: { clean_transcript: TRANSCRIPT, index_card: null }, error: null } };
    rpc.mockResolvedValue({ data: null, error: null });
    workerWorks();
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks for saved recordings, not in Trash, with a transcript and no index, newest first", async () => {
    await indexMissingRecordings(supabase, USER);
    expect(filters).toHaveBeenCalledWith("recordings", "eq", "status", "ready");
    expect(filters).toHaveBeenCalledWith("recordings", "is", "deleted_at", null);
    expect(filters).toHaveBeenCalledWith("recordings", "is", "recording_ai.index_card_embedding", null);
    expect(filters).toHaveBeenCalledWith("recordings", "not", "recording_ai.clean_transcript", "is", null);
    expect(filters).toHaveBeenCalledWith("recordings", "order", "created_at", { ascending: false });
  });

  it("indexes a few per question and leaves the rest for the next", async () => {
    candidates("a", "b", "c", "d", "e");
    await indexMissingRecordings(supabase, USER);
    expect(saved().map((s) => s.p_recording_id)).toEqual(["a", "b", "c"]);
  });

  it("does nothing when everything is indexed", async () => {
    await indexMissingRecordings(supabase, USER);
    expect(model).not.toHaveBeenCalled();
  });

  it("goes on past a recording that fails, so one can't block the others", async () => {
    candidates(RECORDING, OTHER);
    rpc.mockImplementation(async (_, args) => ({ data: null, error: args.p_recording_id === RECORDING ? { code: "XX000" } : null }));
    await indexMissingRecordings(supabase, USER);
    expect(saved().map((s) => s.p_recording_id)).toEqual([RECORDING, OTHER]);
  });

  it("never throws, even when the list can't be read", async () => {
    tables.recordings = { data: null, error: { code: "XX000" } };
    await expect(indexMissingRecordings(supabase, USER)).resolves.toBeUndefined();
    expect(model).not.toHaveBeenCalled();
  });
});
