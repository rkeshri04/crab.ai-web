import { describe, expect, it, vi } from "vitest";
import { withoutTimes } from "@/lib/transcript";
import { placesOf, spokenEvenly, timedText, type Question } from "../times-eval/cases";
import { sourcesFor, type AcrossQuestion } from "../times-eval/across";
import { buildReport, judge, resultLine, scoreAcross, scoreAnswers, summaryLines, type Score } from "../times-eval/score";

vi.mock("server-only", () => ({}));
const { acrossAsker, asker, localWorker } = await import("../times-eval/model");

const paragraphs = ["Welcome to biology.", "Salk used formal", "dehyde to kill it.", "It was a success.", "Goodbye."].map((text, i) => ({
  startTime: i * 30,
  text,
}));
const lecture = { paragraphs, seconds: 150 };
const question: Question = { lecture: "bio", question: "How?", match: ["success"], answer: ["formaldehyde"] };

describe("lectures", () => {
  it("get paragraphs of about half a minute and keep their words", () => {
    const transcript = "Cells divide and then they grow again. ".repeat(200).trim();
    const spoken = spokenEvenly(transcript, 600);
    expect(spoken[0].startTime).toBe(0);
    const gaps = spoken.slice(1).map((p, i) => p.startTime - spoken[i].startTime);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...gaps)).toBeLessThan(45);
    expect(withoutTimes(timedText(spoken))).toBe(transcript);
  });

  it("can be cut without spaces, as Japanese is", () => {
    const transcript = "細胞は分裂します。".repeat(100);
    expect(spokenEvenly(transcript, 300).map((p) => p.text.replaceAll(" ", "")).join("")).toBe(transcript);
  });

  it("are searched across paragraphs", () => {
    expect(placesOf(["formaldehyde"], paragraphs)).toEqual([1, 2]);
    expect(placesOf(["biology", "Goodbye"], paragraphs)).toEqual([0, 4]);
    expect(placesOf(["polio"], paragraphs)).toEqual([]);
  });
});

describe("scoring", () => {
  const rightness = (timed: string) => scoreAnswers(question, lecture, { timed, plain: "" }).times.map((t) => t.right);

  it("takes a time within one paragraph of the place for right", () => {
    expect(rightness("[1:00] [1:30] [2:00]")).toEqual([true, true, true]);
    expect(rightness("[0:30]")).toEqual([false]);
    expect(rightness("[1:30, 0:00]")).toEqual([true, false]);
  });

  it("notes a time that isn't in the transcript, which can still lead to the right place", () => {
    const score = scoreAnswers(question, lecture, { timed: "[1:30] [1:35]", plain: "" });
    expect(score.times).toEqual([
      { time: "1:30", right: true, copied: true },
      { time: "1:35", right: true, copied: false },
    ]);
    expect(judge([score]).invented).toBe(1);
  });

  it("takes a time past the end for wrong", () => expect(rightness("[9:00]")).toEqual([false]));

  it("looks for the answer apart from its times", () => {
    const score = scoreAnswers({ ...question, answer: ["3"] }, lecture, { timed: "Five [1:30]", plain: "3" });
    expect([score.timedAnswered, score.plainAnswered]).toEqual([false, true]);
  });

  it("passes only with enough right times, enough answers with one, and answers that are no worse", () => {
    const good = scoreAnswers(question, lecture, { timed: "Formaldehyde [1:30]", plain: "Formaldehyde" });
    const wrong = scoreAnswers(question, lecture, { timed: "Formaldehyde [0:00]", plain: "Formaldehyde" });
    const untimed = scoreAnswers(question, lecture, { timed: "Formaldehyde", plain: "Formaldehyde" });
    const worse = scoreAnswers(question, lecture, { timed: "Heat [1:30]", plain: "Formaldehyde" });
    const run = (other: Score, others: number, all = 20) => judge(Array.from({ length: all }, (_, i) => (i < others ? other : good))).passed;

    expect(run(good, 0)).toBe(true);
    expect(run(good, 0, 19)).toBe(false);
    expect([run(wrong, 2), run(wrong, 3)]).toEqual([true, false]);
    expect([run(untimed, 4), run(untimed, 5)]).toEqual([true, false]);
    expect([run(worse, 1), run(worse, 2)]).toEqual([true, false]);
  });

  it("says how each question went, and why it failed", () => {
    const line = (timed: string | null) => resultLine(scoreAnswers(question, lecture, { timed, plain: "" }));
    expect(line("Formaldehyde [1:30]")).toBe("PASS How?");
    expect(line("Formaldehyde [1:30][0:00]")).toBe("FAIL How? (1 of 2 times wrong: 0:00)");
    expect(line("Heat")).toBe("FAIL How? (answer not found; cites no time)");
  });

  it("reports what to look at first", () => {
    const good = scoreAnswers(question, lecture, { timed: "Formaldehyde [1:30]", plain: "Formaldehyde" });
    const none = scoreAnswers({ ...question, question: "Why?" }, lecture, { timed: null, plain: null });
    const report = buildReport(summaryLines(judge([good, none]), 2), [good, none]);
    expect(report).toContain("Verdict: FAIL");
    expect(report.indexOf("Check: Why?")).toBeLessThan(report.indexOf("## How?"));
  });
});

describe("questions across lectures", () => {
  // Paragraphs of about 30 seconds: a minute holds two.
  const spoken = (name: string, remark: string) => ({
    name,
    title: name,
    folder: [],
    date: "2026-10-01",
    language: "en" as const,
    minutes: 5,
    transcript: `${"some other words here ".repeat(40)}${remark} ${"and more words after ".repeat(40)}`,
    summary: null,
  });
  const library = ["bio-1", "bio-2", "bio-3", "bio-4", "bio-5", "bio-6"].map((name) => spoken(name, name === "bio-5" ? "formaldehyde" : "nothing"));
  const across: AcrossQuestion = { question: "How?", places: [{ lecture: "bio-5", match: ["formaldehyde"] }], answer: ["formaldehyde"] };
  const { sources, lectures } = sourcesFor(across, library);
  const refOf = (name: string) => [...lectures].find(([, l]) => l.name === name)![0];

  it("are sent with the lectures next to theirs, timed as the app sends them", () => {
    expect([...lectures.values()].map((l) => l.name).sort()).toEqual(["bio-1", "bio-2", "bio-5", "bio-6"]);
    expect(sources).toHaveLength(4);
    for (const { text } of sources) expect(text).toMatch(/^\[0:00\] .*\[2:\d\d\] /s);
  });

  it("take a time for right only in the lecture that says it", () => {
    const [time] = /\d+:\d+$/.exec(scoreAcross(across, lectures, { timed: "", plain: "" }).places)!;
    const [right, wrong] = [refOf("bio-5"), refOf("bio-6")];
    const score = scoreAcross(across, lectures, { timed: `Formaldehyde [${right} @ ${time}][${wrong} @ ${time}] [${right} @ 0:00] [9 @ ${time}] [${right}]`, plain: `Formaldehyde [${right}]` });
    expect(score.times.map((t) => [t.time, t.right])).toEqual([
      [`bio-5 ${time}`, true],
      [`bio-6 ${time}`, false],
      ["bio-5 0:00", false],
      [`source 9 ${time}`, false],
    ]);
    expect([score.timedAnswered, score.plainAnswered]).toEqual([true, true]);
  });

  it("are asked through the chat's own prompt", async () => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "http://localhost/");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    const model = vi.fn<typeof fetch>(async () => new Response('data: {"response":"Heat [1 @ 0:31]"}\n\ndata: [DONE]\n\n'));
    const ask = acrossAsker({ fetchImpl: localWorker({ accountId: "acc", apiToken: "tok", fetchImpl: model }) });
    expect(await ask(sources, "Lectures covered: 4.", "Why?")).toBe("Heat [1 @ 0:31]");
    const prompt = JSON.parse(model.mock.calls[0][1]!.body as string).messages[0].content;
    expect(prompt).toContain("[2 @ 12:34]");
    expect(prompt).toContain("<<<PLANNER>>>");
    vi.unstubAllEnvs();
  });
});

describe("asking the model", () => {
  it("runs the worker's own code against Workers AI", async () => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "http://localhost/");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    const model = vi.fn<typeof fetch>(async () => new Response('data: {"response":"Heat [0:31]"}\n\ndata: [DONE]\n\n'));
    const ask = asker({ fetchImpl: localWorker({ accountId: "acc", apiToken: "tok", fetchImpl: model }) });

    expect(await ask("[0:00] cells", "Why?")).toBe("Heat [0:31]");
    expect(model.mock.calls[0][0]).toContain("/accounts/acc/ai/run/@cf/");
    expect(JSON.parse(model.mock.calls[0][1]!.body as string).messages[0].content).toContain("[0:00] cells");
    vi.unstubAllEnvs();
  });

  it("waits when the worker is asked too often", async () => {
    vi.stubEnv("CRAB_AI_WORKER_URL", "http://localhost/");
    vi.stubEnv("CRAB_AI_WORKER_SECRET", "s".repeat(40));
    const wait = vi.fn(async () => {});
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(new Response("Yes"));
    expect(await asker({ wait, fetchImpl })("T", "Q")).toBe("Yes");
    expect(wait).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });
});
