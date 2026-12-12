import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { normalizeForMatch } from "@/lib/planner/quote";

/** A library of lectures, and questions with where their answers are. See README.md. */

/** Words, any one of which shows the answer is there. */
const words = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).transform((m) => [m].flat());

export const lectureSchema = z.strictObject({
  title: z.string().min(1),
  /** Folder names from the top; empty for Home. */
  folder: z.array(z.string()).default([]),
  /** The day it was recorded. Today's choice sends the newest first, so dates matter. */
  date: z.iso.date(),
  language: z.enum(["en", "ja"]),
  minutes: z.number().positive().default(60),
});

export interface Lecture extends z.infer<typeof lectureSchema> {
  /** The file name without its extension; questions name lectures by it. */
  name: string;
  transcript: string;
  /** The summary the app stored, if it was copied in. */
  summary: string | null;
}

export const questionsSchema = z
  .array(
    z
      .strictObject({
        question: z.string().min(1),
        /** topic: what a lecture is about. detail: something said in passing, which a description of the lecture leaves out. */
        kind: z.enum(["topic", "detail"]),
        expected: z.array(z.strictObject({ lecture: z.string().min(1), match: words.optional() })).min(1),
      })
      .refine((q) => q.kind === "topic" || q.expected.every((e) => e.match), {
        message: "A detail question needs match words for each of its lectures.",
      }),
  )
  .min(1);

export type Question = z.infer<typeof questionsSchema>[number];

/** One lecture from its files' contents. */
export function parseLecture(name: string, json: unknown, transcript: string, summary: string | null): Lecture {
  const parsed = lectureSchema.safeParse(json);
  if (!parsed.success) throw new Error(`library/${name}.json: ${parsed.error.message}`);
  if (!transcript.trim()) throw new Error(`library/${name}.txt is empty.`);
  return { name, ...parsed.data, transcript, summary: summary?.trim() || null };
}

/**
 * Mistakes in the cases themselves. Words that aren't in the transcript would
 * make a question unanswerable by any strategy, so they are caught before a run.
 */
export function caseProblems(library: readonly Lecture[], questions: readonly Question[]): string[] {
  const byName = new Map(library.map((l) => [l.name, l]));
  const problems: string[] = [];
  questions.forEach(({ question, expected }, i) => {
    const label = `Question ${i + 1} ("${question.slice(0, 60)}")`;
    for (const { lecture, match } of expected) {
      const found = byName.get(lecture);
      if (!found) {
        problems.push(`${label}: no lecture named "${lecture}" in library/.`);
        continue;
      }
      const transcript = normalizeForMatch(found.transcript);
      if (match && !match.some((w) => transcript.includes(normalizeForMatch(w)))) {
        problems.push(`${label}: none of ${JSON.stringify(match)} is in ${lecture}.txt.`);
      }
    }
  });
  return problems;
}

/** The questions of a run: `questions.json`, or another file of the cases' folder, such as the held-out set. */
export const DEFAULT_QUESTIONS = "questions.json";

/** Rejects a path, so a file name can't reach outside the cases' folder. */
function questionsFileName(file: string): string {
  if (!/^[\w.-]+\.json$/.test(file) || file.startsWith(".")) throw new Error(`A questions file is a name like questions-heldout.json, not "${file}".`);
  return file;
}

/** Reads `library/` and a questions file (`questions.json` unless one is given) from `dir`, and refuses cases with mistakes. */
export function readCases(dir: string, file = DEFAULT_QUESTIONS): { library: Lecture[]; questions: Question[] } {
  const libraryDir = path.join(dir, "library");
  const questionsFile = path.join(dir, questionsFileName(file));
  if (!existsSync(libraryDir) || !existsSync(questionsFile)) {
    throw new Error(`No library/ or ${file} in ${dir}. See tests/routing-eval/README.md.`);
  }

  const files = readdirSync(libraryDir);
  const library = files
    .filter((f) => f.endsWith(".txt"))
    .sort()
    .map((file) => {
      const name = file.slice(0, -4);
      const read = (suffix: string) => readFileSync(path.join(libraryDir, `${name}${suffix}`), "utf8");
      if (!files.includes(`${name}.json`)) throw new Error(`library/${file} has no ${name}.json with its title, date and language.`);
      const summary = files.includes(`${name}.summary.md`) ? read(".summary.md") : null;
      return parseLecture(name, JSON.parse(read(".json")), read(".txt"), summary);
    });
  if (library.length === 0) throw new Error(`No transcripts in ${libraryDir}.`);

  const parsed = questionsSchema.safeParse(JSON.parse(readFileSync(questionsFile, "utf8")));
  if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);

  const problems = caseProblems(library, parsed.data);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { library, questions: parsed.data };
}
