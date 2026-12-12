import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutPassages } from "@/lib/chat-routing";
import { DEFAULT_QUESTIONS, caseProblems, parseLecture, questionsSchema, readCases, type Lecture, type Question } from "../routing-eval/cases";
import { buildReport, reportFile } from "../routing-eval/report";
import { evalBudget, judge, scoreQuestion, type QuestionScore } from "../routing-eval/score";
import { deployedWorkerModel, workersAiModel, type RoutingModel } from "../routing-eval/model";
import { summaryLines } from "../routing-eval/report";
import { STRATEGIES, cards, cardsAndPassages, chatSources, chatTexts, today } from "../routing-eval/strategies";

// The deployed worker's code is the app's own (src/server/ai.ts), which only the server may import.
vi.mock("server-only", () => ({}));

const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

function lecture(name: string, transcript: string, extra: Partial<Lecture> = {}): Lecture {
  return { name, title: name, folder: [], date: day(0), language: "en", minutes: 60, transcript, summary: null, ...extra };
}

const question = (q: Partial<Question> & Pick<Question, "expected">): Question => ({ question: "?", kind: "topic", ...q });

/** Filler that holds none of the words the tests look for. */
const filler = (chars: number) => "lorem ipsum dolor sit amet ".repeat(Math.ceil(chars / 27)).slice(0, chars);

describe("cases", () => {
  it("needs match words for a detail question and turns one word into a list", () => {
    expect(questionsSchema.safeParse([{ question: "When?", kind: "detail", expected: [{ lecture: "a" }] }]).success).toBe(false);
    const [parsed] = questionsSchema.parse([{ question: "When?", kind: "detail", expected: [{ lecture: "a", match: "exam" }] }]);
    expect(parsed.expected[0].match).toEqual(["exam"]);
  });

  it("reads a lecture's details with defaults, and names the file when they are wrong", () => {
    expect(parseLecture("bio", { title: "Bio", date: "2026-10-05", language: "en" }, "text", "  ")).toMatchObject({
      folder: [],
      minutes: 60,
      summary: null,
    });
    expect(() => parseLecture("bio", { title: "Bio", date: "5 Oct", language: "en" }, "text", null)).toThrow("library/bio.json");
    expect(() => parseLecture("bio", { title: "Bio", date: "2026-10-05", language: "en" }, " \n", null)).toThrow("empty");
  });

  it("finds unknown lectures and words the transcript doesn't hold, ignoring case and punctuation", () => {
    const library = [lecture("bio", "The exam is Open-Book, by the way.")];
    const problems = caseProblems(library, [
      question({ expected: [{ lecture: "bio", match: ["open book"] }] }),
      question({ expected: [{ lecture: "chem" }] }),
      question({ expected: [{ lecture: "bio", match: ["closed book"] }] }),
    ]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('no lecture named "chem"');
    expect(problems[1]).toContain("closed book");
  });
});

describe("reading cases", () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  function casesFolder() {
    const dir = mkdtempSync(path.join(tmpdir(), "routing-cases-"));
    folders.push(dir);
    mkdirSync(path.join(dir, "library"));
    writeFileSync(path.join(dir, "library", "a.txt"), "the exam is open book");
    writeFileSync(path.join(dir, "library", "a.json"), JSON.stringify({ title: "A", date: "2026-01-01", language: "en" }));
    const asks = (question: string) => JSON.stringify([{ question, kind: "topic", expected: [{ lecture: "a" }] }]);
    writeFileSync(path.join(dir, "questions.json"), asks("tuning?"));
    writeFileSync(path.join(dir, "questions-heldout.json"), asks("held out?"));
    return dir;
  }

  it("reads the tuning questions, or the file it is asked for from the same library", () => {
    const dir = casesFolder();
    expect(readCases(dir).questions[0].question).toBe("tuning?");
    expect(readCases(dir, DEFAULT_QUESTIONS).questions[0].question).toBe("tuning?");
    const heldOut = readCases(dir, "questions-heldout.json");
    expect(heldOut.questions[0].question).toBe("held out?");
    expect(heldOut.library.map((l) => l.name)).toEqual(["a"]);
  });

  it("refuses a questions file that is missing, or a path that leaves the folder", () => {
    const dir = casesFolder();
    expect(() => readCases(dir, "questions-other.json")).toThrow("questions-other.json");
    for (const file of ["../questions.json", "/etc/passwd", ".hidden.json", "questions.txt", "a/b.json"]) {
      expect(() => readCases(dir, file)).toThrow("A questions file is a name");
    }
  });

  it("names a report after its questions, so a held-out run keeps the tuning report", () => {
    expect(reportFile("cards", "questions.json")).toBe("report-cards.md");
    expect(reportFile("cards+passages", "questions-heldout.json")).toBe("report-cards+passages-heldout.md");
    expect(reportFile("cards", "final.json")).toBe("report-cards-final.md");
  });
});

describe("the database's rules, copied", () => {
  it("lists the newest first, ties by name, counting characters as Postgres does", () => {
    const sources = chatSources([lecture("b", "𠀋𠀋", { date: day(1) }), lecture("a", "x", { date: day(1) }), lecture("c", "x", { date: day(2) })]);
    expect(sources.recordings.map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sources.recordings[2].chars).toBe(2);
  });

  it("sends a short transcript whole, cuts a long one at both ends, and skips a missing summary", () => {
    const library = [lecture("short", "abc"), lecture("long", "0123456789")];
    expect(
      chatTexts(library, [
        { id: "short", head: 2, tail: 1 },
        { id: "long", head: 3, tail: 0 },
        { id: "long", summary: true },
        { id: "gone", head: 1, tail: 1 },
      ]),
    ).toEqual([
      { id: "short", head: "abc", tail: "", cut: false },
      { id: "long", head: "012", tail: "", cut: true },
    ]);
  });
});

describe("today", () => {
  it("sends everything whole when it fits", async () => {
    const library = [lecture("a", "the midterm is open book"), lecture("b", filler(1_000), { date: day(1) })];
    const sent = await today(library).choose(question({ expected: [{ lecture: "a" }] }), 400_000);
    expect(sent.map((s) => [s.lecture, s.how])).toEqual([
      ["a", "whole"],
      ["b", "whole"],
    ]);
  });

  it("loses a detail in the middle of a shortened lecture, though its topic counts as sent", async () => {
    const library = [
      lecture("old", `${filler(15_000)} the exam is open book ${filler(15_000)}`),
      ...[1, 2, 3].map((i) => lecture(`new-${i}`, filler(30_000), { date: day(i) })),
    ];
    const strategy = today(library);
    const detail = question({ kind: "detail", expected: [{ lecture: "old", match: ["open book"] }] });
    const score = scoreQuestion(detail, await strategy.choose(detail, 60_000));
    expect(score.lectures).toEqual([{ lecture: "old", how: "shortened", found: false }]);

    const topic = question({ expected: [{ lecture: "old" }] });
    expect(scoreQuestion(topic, await strategy.choose(topic, 60_000)).answered).toBe(true);
  });

  it("gives the oldest lectures' place to their summary, or leaves them out", async () => {
    const library = Array.from({ length: 40 }, (_, i) =>
      lecture(`l${String(i).padStart(2, "0")}`, filler(5_000), { date: day(i), summary: i % 2 ? filler(500) : null }),
    );
    const sent = await today(library).choose(question({ expected: [{ lecture: "l00" }] }), 60_000);
    const how = (name: string) => sent.find((s) => s.lecture === name)?.how ?? "left out";
    expect([how("l00"), how("l01"), how("l39")]).toEqual(["left out", "summary", "shortened"]);
  });
});

/** A model that reads two topics: a text is about "alpha", "beta" or neither. */
function fakeModel() {
  const model = {
    card: vi.fn(async (text: string) => `Topic: ${text.slice(0, 20)}`),
    embed: vi.fn(async (texts: readonly string[]) => texts.map((t) => [t.includes("alpha") ? 1 : 0, t.includes("beta") ? 1 : 0, 0.01])),
  } satisfies RoutingModel;
  return model;
}

describe("cards", () => {
  const library = [
    lecture("old", `alpha ${filler(14_000)} the exam is open book ${filler(15_000)}`),
    ...[1, 2, 3].map((i) => lecture(`new-${i}`, `beta ${filler(30_000)}`, { date: day(i) })),
  ];
  const detail = question({ kind: "detail", question: "alpha exam format?", expected: [{ lecture: "old", match: ["open book"] }] });

  it("sends the lecture whose card is nearest the question whole, where today shortens it", async () => {
    expect(scoreQuestion(detail, await today(library).choose(detail, 60_000)).answered).toBe(false);

    const sent = await cards(library, fakeModel()).choose(detail, 60_000);
    expect(sent.find((s) => s.lecture === "old")?.how).toBe("whole");
    expect(scoreQuestion(detail, sent).answered).toBe(true);
  });

  it("sends the same as today when the library fits the budget", async () => {
    const strategy = cards(library, fakeModel());
    const [chosen, newest] = [await strategy.choose(detail, 400_000), await today(library).choose(detail, 400_000)];
    expect(chosen.map((s) => [s.lecture, s.how, s.text])).toEqual(newest.map((s) => [s.lecture, s.how, s.text]));
  });

  it("writes each card once, and only when a question is asked", async () => {
    const model = fakeModel();
    const strategy = cards(library, model);
    expect(model.card).not.toHaveBeenCalled();

    await strategy.choose(detail, 60_000);
    await strategy.choose(detail, 60_000);
    expect(model.card).toHaveBeenCalledTimes(library.length);
    // The cards go in one call, and each question in its own.
    expect(model.embed.mock.calls.map(([texts]) => texts.length)).toEqual([4, 1, 1]);
  });

  it("reports the characters it embedded", async () => {
    const strategy = cards(library, fakeModel());
    await strategy.choose(detail, 60_000);
    expect(strategy.notes?.()).toEqual(["Characters embedded: 27 per lecture (its card), 18 per question"]);
    expect(summaryLines("cards", 60_000, judge([], library, 60_000), [], strategy.notes?.())).toContain("Characters embedded");
  });
});

/** Like fakeModel, with a third topic that only a passage can hold: a card is read from a transcript's first 20 characters. */
function passageModel() {
  return {
    card: vi.fn(async (text: string) => `Topic: ${text.slice(0, 20)}`),
    embed: vi.fn(async (texts: readonly string[]) =>
      texts.map((t) => [t.includes("alpha") ? 1 : 0, t.includes("beta") ? 1 : 0, t.includes("gamma") ? 1 : 0, 0.01]),
    ),
  } satisfies RoutingModel;
}

describe("cards and passages", () => {
  // The card of every lecture is equally far from the question; only one passage of "old" is near it.
  const library = [
    lecture("old", `alpha ${filler(14_000)} the gamma remark ${filler(14_000)}`),
    ...[1, 2].map((i) => lecture(`new-${i}`, `beta ${filler(30_000)}`, { date: day(i) })),
  ];
  const aside = question({ kind: "detail", question: "the gamma remark?", expected: [{ lecture: "old", match: ["gamma remark"] }] });

  it("lets a passage bring in a whole lecture its card ranks last", async () => {
    const byCard = await cards(library, passageModel()).choose(aside, 80_000);
    expect(byCard.map((s) => s.lecture)).not.toContain("old");
    expect(scoreQuestion(aside, byCard).answered).toBe(false);

    const sent = await cardsAndPassages(library, passageModel()).choose(aside, 80_000);
    expect(sent.find((s) => s.lecture === "old")?.how).toBe("whole");
    expect(scoreQuestion(aside, sent).answered).toBe(true);
  });

  it("embeds the cards and passages once, in one call, and each question alone", async () => {
    const model = passageModel();
    const strategy = cardsAndPassages(library, model);
    expect(model.embed).not.toHaveBeenCalled();

    await strategy.choose(aside, 80_000);
    await strategy.choose(aside, 80_000);
    expect(model.card).toHaveBeenCalledTimes(library.length);
    const passages = library.reduce((sum, l) => sum + cutPassages(l.transcript).length, 0);
    expect(model.embed.mock.calls.map(([texts]) => texts.length)).toEqual([library.length + passages, 1, 1]);
  });

  it("sends the same as today when the library fits the budget", async () => {
    const [chosen, newest] = [await cardsAndPassages(library, passageModel()).choose(aside, 400_000), await today(library).choose(aside, 400_000)];
    expect(chosen.map((s) => [s.lecture, s.how, s.text])).toEqual(newest.map((s) => [s.lecture, s.how, s.text]));
  });

  it("takes the size and overlap of passages it is given, and reports what it embedded", async () => {
    const small = cardsAndPassages(library, passageModel(), { size: 500, overlap: 50 });
    const usual = cardsAndPassages(library, passageModel());
    await small.choose(aside, 80_000);
    await usual.choose(aside, 80_000);

    expect(small.notes?.()).toEqual([
      expect.stringMatching(/^Characters embedded: \d+ per lecture \(its card\) and \d+ \(its \d+ passages\), 17 per question$/),
      "Passages: up to 500 weighted characters, 50 repeated",
      "Fusion: passages count 16 times, rank constant 60",
    ]);
    expect(usual.notes?.()[1]).toBe("Passages: up to 1000 weighted characters, 200 repeated");
    const count = (notes?: string[]) => Number(notes?.[0].match(/its (\d+) passages/)?.[1]);
    expect(count(small.notes?.())).toBeGreaterThan(count(usual.notes?.()));
  });

  const folders: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it("is run by name, with passages cut as the environment says", () => {
    const casesDir = mkdtempSync(path.join(tmpdir(), "routing-strategy-"));
    folders.push(casesDir);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "account");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "token");

    expect(STRATEGIES["cards+passages"](library, { casesDir }).name).toBe("cards+passages");
    vi.stubEnv("ROUTING_EVAL_PASSAGE_SIZE", "many");
    expect(() => STRATEGIES["cards+passages"](library, { casesDir })).toThrow("ROUTING_EVAL_PASSAGE_SIZE");
    vi.stubEnv("ROUTING_EVAL_PASSAGE_SIZE", "");
    vi.stubEnv("ROUTING_EVAL_PASSAGE_WEIGHT", "heavy");
    expect(() => STRATEGIES["cards+passages"](library, { casesDir })).toThrow("ROUTING_EVAL_PASSAGE_WEIGHT");
    vi.unstubAllEnvs();
    expect(() => STRATEGIES["cards+passages"](library, { casesDir })).toThrow("CLOUDFLARE_ACCOUNT_ID");
  });
});

describe("the model's answers", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });
  const cacheFolder = () => (dir = path.join(mkdtempSync(path.join(tmpdir(), "routing-eval-")), "cache"));

  const vector = (n: number) => [n, 1, 0];
  /** Answers like Workers AI: a card for the text model, one vector for each text for the embedding model. */
  function workersAi(status = 200) {
    return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const result = String(url).endsWith("bge-m3")
        ? { shape: [body.text.length, 3], data: body.text.map((t: string) => vector(t.length)) }
        : { choices: [{ message: { content: `<|channel>thought hmm<channel|>Topic: ${body.messages[1].content.length}` } }] };
      return new Response(status === 200 ? JSON.stringify({ result }) : "no", { status });
    });
  }
  const modelWith = (fetchImpl: ReturnType<typeof workersAi>, cache = cacheFolder()) =>
    workersAiModel({ accountId: "acct", apiToken: "token", cache, fetchImpl: fetchImpl as unknown as typeof fetch });

  it("asks once for a card and keeps it, until the prompt or the text changes", async () => {
    const fetchImpl = workersAi();
    const cache = cacheFolder();
    const first = await modelWith(fetchImpl, cache).card("a lecture");
    expect(first).toMatch(/^Topic: \d+$/);
    expect(await modelWith(fetchImpl, cache).card("a lecture")).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await modelWith(fetchImpl, cache).card("another lecture");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toContain("/accounts/acct/ai/run/@cf/google/gemma-4-26b-a4b-it");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token");
  });

  it("embeds only the texts it hasn't kept, in batches of 100, and returns them in order", async () => {
    const fetchImpl = workersAi();
    const cache = cacheFolder();
    const model = modelWith(fetchImpl, cache);
    const texts = Array.from({ length: 150 }, (_, i) => "x".repeat(i + 1));

    expect(await model.embed(texts.slice(0, 5))).toEqual(texts.slice(0, 5).map((t) => vector(t.length)));
    const all = await model.embed([...texts, texts[0]]);
    expect(all).toHaveLength(151);
    expect(all.map((v) => v[0])).toEqual([...texts, texts[0]].map((t) => t.length));

    const batches = fetchImpl.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).text.length);
    expect(batches).toEqual([5, 100, 45]);
    expect(readdirSync(cache)).toHaveLength(150);
  });

  it("keeps a call under 100,000 characters, as the model's token limit needs", async () => {
    const fetchImpl = workersAi();
    const texts = Array.from({ length: 60 }, (_, i) => `${i}`.padEnd(3_000, "x"));
    expect(await modelWith(fetchImpl).embed(texts)).toHaveLength(60);

    const batches = fetchImpl.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).text.length);
    expect(batches).toEqual([33, 27]);
  });

  it("stops the run when Workers AI refuses or sends something unusable", async () => {
    await expect(modelWith(workersAi(401)).card("text")).rejects.toThrow("401");
    await expect(modelWith(workersAi(401)).embed(["text"])).rejects.toThrow("401");

    const wrongCount = vi.fn(async () => new Response(JSON.stringify({ result: { data: [[1, 2]] } })));
    await expect(modelWith(wrongCount as never).embed(["a", "b"])).rejects.toThrow("unexpected embeddings");
    const noCard = vi.fn(async () => new Response(JSON.stringify({ result: { choices: [{ message: { content: null } }] } })));
    await expect(modelWith(noCard as never).card("text")).rejects.toThrow("no card");
  });
});

describe("the deployed worker", () => {
  const SIZE = 1_024;
  /** Answers like the worker: a card, or one vector for each text. `replies` are statuses to give first. */
  function worker(...replies: number[]) {
    return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const status = replies.shift() ?? 200;
      if (status !== 200) return new Response(JSON.stringify({ error: "no" }), { status });
      const body = JSON.parse(String(init?.body));
      if (body.card) return Response.json({ response: `Card of ${body.card.text}` });
      return Response.json({ vectors: body.embed.texts.map((t: string) => Array.from({ length: SIZE }, (_, i) => (i === 0 ? t.length : 0))) });
    });
  }
  const modelOn = (fetchImpl: ReturnType<typeof worker>, wait = vi.fn(async () => {})) => ({
    wait,
    model: deployedWorkerModel({ fetchImpl: fetchImpl as unknown as typeof fetch, wait }),
  });
  const sentTo = (fetchImpl: ReturnType<typeof worker>) => fetchImpl.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

  beforeEach(() => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "https://worker.test");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
  });
  afterEach(() => vi.unstubAllEnvs());

  it("asks for a card as the app does, as a user of its own", async () => {
    const fetchImpl = worker();
    expect(await modelOn(fetchImpl).model.card("a lecture")).toBe("Card of a lecture");
    const [[url, init]] = fetchImpl.mock.calls;
    expect(String(url)).toBe("https://worker.test");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${"s".repeat(40)}`);
    expect(headers["X-Crab-User-Id"]).toBe("e0000000-0000-4000-8000-000000000001");
    expect(sentTo(fetchImpl)[0]).toMatchObject({ card: { text: "a lecture" } });
  });

  it("embeds in the batches the app sends, keeping the order, and keeps nothing between runs", async () => {
    const fetchImpl = worker();
    const { model } = modelOn(fetchImpl);
    const texts = Array.from({ length: 250 }, (_, i) => "x".repeat((i % 20) + 1));

    const vectors = await model.embed(texts);
    expect(vectors.map((v) => v[0])).toEqual(texts.map((t) => t.length));
    expect(sentTo(fetchImpl).map((b) => b.embed.texts.length)).toEqual([100, 100, 50]);

    await model.embed(texts.slice(0, 3));
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("waits and asks again when the worker says to slow down", async () => {
    const fetchImpl = worker(429, 429);
    const { model, wait } = modelOn(fetchImpl);
    expect(await model.embed(["a"])).toHaveLength(1);
    expect(wait).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(61_000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it.each([502, 503, 401])("stops the run when the worker answers %i, rather than ranking without a card", async (status) => {
    const fetchImpl = worker(status);
    const { model, wait } = modelOn(fetchImpl);
    // The app reports any other failure of the worker as a 502 that names the status.
    await expect(model.card("a lecture")).rejects.toThrow(`The worker answered 502: AI service error: ${status}`);
    expect(wait).not.toHaveBeenCalled();
  });

  it("stops the run when the worker isn't set up", async () => {
    vi.stubEnv("CRAB_AI_WORKER_URL", undefined);
    vi.stubEnv("CRAB_AI_WORKER_SECRET", undefined);
    await expect(modelOn(worker()).model.embed(["a"])).rejects.toThrow("The worker answered 503: The AI assistant isn't configured.");
  });

  it("stops the run when the vectors are the wrong size", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ vectors: [[1, 2, 3]] }));
    await expect(modelOn(fetchImpl as unknown as ReturnType<typeof worker>).model.embed(["a"])).rejects.toThrow(/unusable vectors/);
  });
});

describe("scoring", () => {
  it("counts an answer found in a summary, but not a topic sent only as a summary", () => {
    const sent = [{ lecture: "a", how: "summary" as const, text: "The midterm is open book." }];
    expect(scoreQuestion(question({ expected: [{ lecture: "a", match: ["open book"] }] }), sent).answered).toBe(true);
    expect(scoreQuestion(question({ expected: [{ lecture: "a" }] }), sent).answered).toBe(false);
  });

  it("needs every lecture a question names", () => {
    const sent = [{ lecture: "a", how: "whole" as const, text: "x" }];
    const score = scoreQuestion(question({ expected: [{ lecture: "a" }, { lecture: "b" }] }), sent);
    expect(score.answered).toBe(false);
    expect(score.lectures[1]).toEqual({ lecture: "b", how: "left out", found: false });
  });

  const scored = (kind: Question["kind"], answered: boolean, lectureName = "en"): QuestionScore => ({
    question: question({ kind, expected: [{ lecture: lectureName, match: ["x"] }] }),
    answered,
    lectures: [],
    sentSize: 0,
  });
  const library = [lecture("en", filler(100_000)), lecture("ja", filler(100_000), { language: "ja" })];

  it("passes only with enough questions and a library larger than the budget", () => {
    const enough = [
      ...Array.from({ length: 12 }, () => scored("topic", true)),
      ...Array.from({ length: 8 }, () => scored("detail", true)),
    ];
    expect(judge(enough, library, 100_000).verdict).toBe("pass");
    expect(judge(enough, library, 150_000)).toMatchObject({ verdict: "incomplete", missing: [expect.stringContaining("ROUTING_EVAL_BUDGET")] });
    expect(judge(enough.slice(0, 12), library, 100_000).verdict).toBe("incomplete");
  });

  it("fails below the bar whatever the cases", () => {
    const scores = [...Array.from({ length: 9 }, () => scored("detail", true)), scored("detail", false), scored("topic", false)];
    expect(judge(scores, library, 100_000)).toMatchObject({ verdict: "fail", detail: 0.9, topic: 0 });
  });

  it("reads the budget from the environment within limits", () => {
    expect(evalBudget(undefined, 400_000)).toBe(400_000);
    expect(evalBudget("100000", 400_000)).toBe(100_000);
    expect(() => evalBudget("10000", 400_000)).toThrow();
    expect(() => evalBudget("lots", 400_000)).toThrow();
  });

  it("lists missed questions first in the report", () => {
    const report = buildReport("Verdict: FAIL", [scored("topic", true), scored("detail", false)]);
    expect(report.indexOf("**Missed**")).toBeLessThan(report.indexOf("**Answered**"));
  });
});
