import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanItem } from "@/lib/planner/result";
import { deployedWorker, workersAi } from "../planner-eval/model";
import { caseSchema, judge, scoreCase, type CaseScore } from "../planner-eval/score";

vi.mock("server-only", () => ({}));

const found = (title: string, dueDate: string | null, type: ScanItem["type"] = "quiz"): ScanItem => ({
  type,
  title,
  quote: title,
  dateWords: null,
  dueDate,
  dueTime: null,
  sameAs: null,
});
const { expected } = caseSchema.parse({
  language: "en",
  lectureDate: "2026-10-07",
  expected: [
    { type: "quiz", date: "2026-10-09", match: "quiz" },
    { type: "quiz", date: "2026-10-16", match: "quiz" },
    { type: "prep", date: null, match: ["chapter 6", "chapter six"] },
  ],
});

describe("scoreCase", () => {
  it("pairs by date first, so similar items don't swap", () => {
    const score = scoreCase(expected, [found("quiz two", "2026-10-16"), found("quiz one", "2026-10-09")]);
    expect(score).toMatchObject({ right: 2, extra: [], wrongDates: [] });
    expect(score.missed).toHaveLength(1);
  });

  it("reports a wrong date, a date where none was said, and a missing one", () => {
    const score = scoreCase(expected, [
      found("quiz", "2026-10-10"),
      found("quiz", null),
      found("Read chapter six", "2026-10-12", "prep"),
    ]);
    expect(score.wrongDates.map((w) => w.expected)).toEqual(["2026-10-09", null]);
    expect(score.missingDates).toBe(1);
  });

  it("counts a repeat as not right, and the wrong type as not found", () => {
    const score = scoreCase(expected.slice(0, 1), [found("quiz", "2026-10-09"), found("quiz again", "2026-10-20")]);
    expect(score.extra).toHaveLength(1);
    expect(score.wrongDates).toHaveLength(1);
    expect(scoreCase(expected.slice(0, 1), [found("quiz", "2026-10-09", "exam")]).right).toBe(0);
  });
});

describe("judge", () => {
  const score = (over: Partial<CaseScore> = {}): CaseScore => ({
    found: 1,
    right: 1,
    expected: 1,
    extra: [],
    missed: [],
    wrongDates: [],
    missingDates: 0,
    ...over,
  });
  const cases = (n: number, last = score()) =>
    Array.from({ length: n }, (_, i) => ({ language: i === 0 ? ("ja" as const) : ("en" as const), score: i === n - 1 ? last : score() }));

  it("passes ten good transcripts in both languages", () => {
    expect(judge(cases(10))).toMatchObject({ verdict: "pass", precision: 1, recall: 1 });
  });

  it("is incomplete with too few or only one language", () => {
    expect(judge(cases(9)).verdict).toBe("incomplete");
    expect(judge(cases(10).map((c) => ({ ...c, language: "en" as const }))).verdict).toBe("incomplete");
  });

  it("fails on one wrong date, a failed scan, or too many misses", () => {
    expect(judge(cases(10, score({ wrongDates: [{ item: found("q", "2026-01-01"), expected: null }] }))).verdict).toBe("fail");
    expect(judge([...cases(10), { language: "en", score: null }]).verdict).toBe("fail");
    expect(judge(cases(10, score({ found: 0, right: 0, expected: 5 }))).verdict).toBe("fail");
  });
});

describe("workersAi", () => {
  const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const ask = (fetchImpl: typeof fetch) => workersAi({ accountId: "acc", apiToken: "tok", fetchImpl })([]);

  it("sends the scan's settings and returns the text", async () => {
    const fetchImpl = answer({ result: { choices: [{ finish_reason: "stop", message: { content: "{}" } }] } });
    expect(await ask(fetchImpl)).toBe("{}");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/accounts/acc/ai/run/@cf/");
    expect(JSON.parse(init.body as string)).toMatchObject({ temperature: 0, response_format: { type: "json_object" } });
  });

  it("treats a cut-off answer as no answer, and stops on an API error", async () => {
    expect(await ask(answer({ result: { choices: [{ finish_reason: "length", message: { content: "{" } }] } }))).toBeNull();
    await expect(ask(answer({ errors: [] }, 401))).rejects.toThrow("401");
  });
});

describe("deployedWorker", () => {
  const piece = { text: "quiz on Friday", lectureDate: "2026-12-07", upcoming: [] };
  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("asks as the app does, and waits out the rate limit", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 429 }))
      .mockResolvedValueOnce(Response.json({ response: "{}" }));
    const wait = vi.fn(async () => {});
    expect(await deployedWorker({ wait, fetchImpl })(piece)).toBe("{}");
    expect(wait).toHaveBeenCalledOnce();
    expect(JSON.parse(fetchImpl.mock.calls[1][1]?.body as string)).toMatchObject({ scan: piece });
  });

  it("gives no answer for a failed scan, and stops the run without a worker to ask", async () => {
    const failing = vi.fn<typeof fetch>(async () => new Response("{}", { status: 502 }));
    expect(await deployedWorker({ fetchImpl: failing })(piece)).toBeNull();
    vi.stubEnv("CRAB_AI_WORKER_URL", undefined);
    await expect(deployedWorker({ fetchImpl: failing })(piece)).rejects.toThrow("isn't configured");
  });
});
