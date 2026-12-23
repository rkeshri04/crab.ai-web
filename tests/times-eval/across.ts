import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { assembleChatContext, planChatContext } from "@/lib/chat/chat-context";
import { parseLecture, type Lecture as LibraryLecture } from "../routing-eval/cases";
import { chatSources, chatTexts } from "../routing-eval/strategies";
import { placesOf, spokenEvenly, words, type Lecture } from "./cases";

/** Questions asked across several lectures, whose place is known in each lecture that holds the answer. See README.md. */

const acrossQuestionsSchema = z
  .array(
    z.strictObject({
      question: z.string().min(1),
      /** Every lecture where the answer is, and the words of its transcript that hold it. */
      places: z.array(z.strictObject({ lecture: z.string().min(1), match: words })).min(1),
      /** Words, any one of which a right answer holds. */
      answer: words,
    }),
  )
  .min(1);

export type AcrossQuestion = z.infer<typeof acrossQuestionsSchema>[number];

/** Lectures sent beside those that hold the answer. */
const OTHERS = 3;

export const spokenLecture = ({ transcript, minutes }: LibraryLecture): Lecture => ({
  paragraphs: spokenEvenly(transcript, minutes * 60),
  seconds: minutes * 60,
});

/** Reads `questions-across.json` of `casesDir` and the lectures of `libraryDir`, and refuses questions whose place isn't in their lecture. */
export function readAcrossCases(casesDir: string, libraryDir: string): { questions: AcrossQuestion[]; library: LibraryLecture[] } {
  const file = path.join(casesDir, "questions-across.json");
  if (!existsSync(file)) throw new Error(`No questions-across.json in ${casesDir}. See tests/times-eval/README.md.`);
  const questions = acrossQuestionsSchema.parse(JSON.parse(readFileSync(file, "utf8")));

  const library = readdirSync(libraryDir)
    .filter((name) => name.endsWith(".txt"))
    .sort()
    .map((name) => {
      const read = (suffix: string) => readFileSync(path.join(libraryDir, name.replace(/\.txt$/, suffix)), "utf8");
      return parseLecture(name.slice(0, -4), JSON.parse(read(".json")), read(".txt"), null);
    });
  for (const { question, places } of questions) {
    for (const { lecture, match } of places) {
      const found = library.find((l) => l.name === lecture);
      if (!found) throw new Error(`"${question}": no lecture named "${lecture}".`);
      if (placesOf(match, spokenLecture(found).paragraphs).length === 0) {
        throw new Error(`"${question}": none of ${JSON.stringify(match)} is in ${lecture}.txt.`);
      }
    }
  }
  return { questions, library };
}

/**
 * What the app would send if the library held only the question's lectures and the
 * ones next to them by name, which are often of the same course and so easy to mix up.
 */
export function sourcesFor({ places }: AcrossQuestion, library: readonly LibraryLecture[]) {
  const needed = new Set(places.map((p) => p.lecture));
  const first = library.findIndex((l) => needed.has(l.name));
  const others = [...library.slice(first), ...library.slice(0, first)].filter((l) => !needed.has(l.name)).slice(0, OTHERS);
  const covered = library.filter((l) => needed.has(l.name) || others.includes(l));

  const plan = planChatContext(chatSources(covered));
  const { sources, catalog, context } = assembleChatContext(plan, chatTexts(covered, plan.included.map((i) => i.request)));
  const lectures = new Map(sources.map(({ ref }) => [ref, covered.find((l) => l.name === context.sources[ref])!]));
  return { sources, catalog, lectures };
}
