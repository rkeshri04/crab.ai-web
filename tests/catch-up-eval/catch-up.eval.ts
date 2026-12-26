import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { CATCH_UP_PROMPT } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { spokenEvenly } from "../times-eval/cases";

/** `pnpm eval:catch-up`: see README.md in this folder. Calls the deployed worker, so it isn't part of `pnpm test`. */

vi.mock("server-only", () => ({}));

const LIBRARY = path.join(import.meta.dirname, "../routing-eval/cases/library");
const REPORTS = path.join(import.meta.dirname, "cases");
/** Made up, so the evaluation has a rate limit of its own at the worker. */
const EVAL_ID = "e0000000-0000-4000-8000-000000000003";

interface Case {
  name: string;
  lecture: string;
  /** How far into the lecture the button is pressed, from 0 to 1. */
  at: number;
  minutes: number;
  thinking: boolean;
  /** Makes the text worse, or adds to it. */
  change?: (text: string) => string;
}

const cut = (lecture: string, at: number, minutes = 3, thinking = false, note = "", change?: Case["change"]): Case => ({
  name: `${lecture} at ${at * 100}%, ${minutes} min, thinking ${thinking ? "on" : "off"}${note && `, ${note}`}`,
  lecture,
  at,
  minutes,
  thinking,
  change,
});

// Which setting goes first alternates, so a cached prompt doesn't favour one.
const QUICK = [cut("bio-22", 0.5), cut("bio-22", 0.5, 3, true), cut("alg-04", 0.5, 3, true), cut("alg-04", 0.5)];

const LECTURES: [string, number][] = [
  ["bio-06", 0.3],
  ["alg-16", 0.7],
  ["eco-10", 0.4],
  ["phi-07", 0.6],
  ["psy-04", 0.5],
  ["rev-10", 0.8],
  ["la-02", 0.2],
  ["apush-1-1", 0.9],
];

const asSpoken = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, "");
const homework = (text: string) => `${text} oh and before i forget problem set four is due next friday at midnight and the midterm is on march twelfth`;

const FULL = [
  ...LECTURES.flatMap(([lecture, at]) => [cut(lecture, at), cut(lecture, at, 10)]),
  ...LECTURES.slice(0, 4).map(([lecture, at]) => cut(lecture, at, 3, true)),
  cut("bio-22", 0.3, 3, false, "no punctuation", asSpoken),
  cut("eco-14", 0.6, 3, false, "no punctuation", asSpoken),
  cut("psy-03", 0.4, 3, false, "homework added", homework),
  cut("alg-05", 0.5, 3, false, "homework added", homework),
  cut("cw-03", 0.5, 3, false, "garbled", (text) => asSpoken(text).split(" ").filter((_, i) => i % 3 === 0).join(" ")),
  cut("rev-07", 0.5, 3, false, "very short", (text) => text.split(" ").slice(-25).join(" ")),
];

function lastMinutes({ lecture, at, minutes, change }: Case) {
  const file = (extension: string) => readFileSync(path.join(LIBRARY, `${lecture}.${extension}`), "utf8");
  const seconds = JSON.parse(file("json")).minutes * 60;
  const end = seconds * at;
  const text = spokenEvenly(file("txt"), seconds)
    .filter(({ startTime }) => startTime < end && startTime >= end - minutes * 60)
    .map((paragraph) => paragraph.text)
    .join(" ");
  return change ? change(text) : text;
}

/** The answer, and the seconds until its first words and until its end. Waits out the worker's rate limit. */
async function ask(transcript: string, thinking: boolean): Promise<{ answer: string; first: number; total: number }> {
  const started = performance.now();
  const since = () => (performance.now() - started) / 1000;
  const reply = await askWorker({ userId: EVAL_ID, recordingId: EVAL_ID, transcript, history: [], message: CATCH_UP_PROMPT, thinking });
  if ("error" in reply) {
    if (reply.status !== 429) throw new Error(reply.error);
    await new Promise((done) => setTimeout(done, 61_000));
    return ask(transcript, thinking);
  }
  const decoder = new TextDecoder();
  let answer = "";
  let first = 0;
  const reader = reply.stream.getReader();
  for (let chunk = (await reader.read()).value; chunk; chunk = (await reader.read()).value) {
    first ||= since();
    answer += decoder.decode(chunk, { stream: true });
  }
  return { answer: answer.trim(), first, total: since() };
}

/** What the prompt asks for that can be checked without reading. */
function problems(answer: string) {
  const bullets = answer.split("\n").filter((line) => /^\s*[-*•] /.test(line)).length;
  const words = answer.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return [
    !answer.startsWith("**Now:**") && "no Now line",
    (bullets < 2 || bullets > 4) && `${bullets} bullets`,
    words > 100 && `${words} words`,
    /^#/m.test(answer) && "has a heading",
  ].filter(Boolean);
}

it("catches up", { timeout: 30 * 60_000 }, async () => {
  process.loadEnvFile(path.join(import.meta.dirname, "../../.env"));
  const run = process.env.CATCH_UP_EVAL === "full" ? "full" : "quick";
  const sections: string[] = [];
  for (const each of run === "full" ? FULL : QUICK) {
    const transcript = lastMinutes(each);
    const { answer, first, total } = await ask(transcript, each.thinking);
    const line = `${each.name}: first words ${first.toFixed(1)} s, done ${total.toFixed(1)} s, ${transcript.length} chars in, ${problems(answer).join(", ") || "format ok"}`;
    console.log(line);
    sections.push(`## ${line}\n\n${answer}\n\n<details><summary>Transcript sent</summary>\n\n${transcript}\n\n</details>\n`);
    mkdirSync(REPORTS, { recursive: true });
    writeFileSync(path.join(REPORTS, `report-${run}.md`), sections.join("\n"));
    expect.soft(answer).not.toBe("");
  }
});
