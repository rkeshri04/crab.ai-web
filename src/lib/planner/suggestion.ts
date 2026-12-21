import { z } from "zod";
import { folderLabel } from "@/lib/chat/chat-context";
import type { RecordingData } from "@/lib/dashboard";
import { pathTo, type FolderTree } from "@/lib/folder-tree";
import type { ChatAnswerContext } from "@/lib/validation";
import { pairItems, type ExistingItem } from "./match";
import {
  clockSchema,
  endOfDay,
  MAX_SUGGESTIONS,
  PLANNER_LIMITS,
  PLANNER_TYPES,
  tidy,
  type PlannerType,
  type ScanItem,
} from "./result";
import type { PlannerItem } from "./view";

/**
 * Items an answer in chat offers to add to the Planner. The model ends its
 * answer with a marked block for each (asked for in workers/ai/index.js). The
 * answer is stored as written, so the blocks are read, and hidden, every time it
 * is shown. Like the rest of an answer they are untrusted: nothing is saved
 * until the user presses Add.
 */

export const SUGGESTION_OPEN = "<<<ADD TO PLANNER>>>";
export const SUGGESTION_CLOSE = "<<<END ADD TO PLANNER>>>";

export interface PlannerSuggestion {
  type: PlannerType;
  title: string;
  dueDate: string | null;
  /** "HH:MM". */
  dueTime: string | null;
  /** The number of the lecture it came from, as the answer cites it. */
  source: number | null;
  /** The course as the model wrote it, such as "Home / Biology". */
  course: string | null;
}

const blockSchema = z.object({
  type: z.enum(PLANNER_TYPES),
  title: tidy(PLANNER_LIMITS.title),
  // A bad value in these costs only the value: an unclear date is never guessed.
  date: z.iso.date().nullable().catch(null),
  time: clockSchema.nullable().catch(null),
  source: z.int().min(1).nullable().catch(null),
  course: tidy(400).nullable().catch(null),
});

/** Null for a block that isn't an item. */
function readBlock(block: string): PlannerSuggestion | null {
  try {
    // Only the object, in case the model fenced it inside the markers.
    const parsed = blockSchema.safeParse(JSON.parse(block.slice(block.indexOf("{"), block.lastIndexOf("}") + 1)));
    if (!parsed.success) return null;
    const { type, title, date, time, source, course } = parsed.data;
    return { type, title, dueDate: date, dueTime: date && time ? endOfDay(time) : null, source, course };
  } catch {
    return null;
  }
}

/** `text` without a code fence left open at its end, which the model put around a block. */
function withoutOpenFence(text: string): string {
  const fences = [...text.matchAll(/^ {0,3}```.*$/gm)];
  const last = fences.at(-1);
  if (!last || fences.length % 2 === 0 || text.slice(last.index + last[0].length).trim()) return text;
  return text.slice(0, last.index);
}

/** How much of the opening marker `text` ends with, while the rest is still on its way. */
function partialMarkerLength(text: string): number {
  // A single "<" is more likely the answer's own.
  for (let length = SUGGESTION_OPEN.length - 1; length > 1; length--) {
    if (text.endsWith(SUGGESTION_OPEN.slice(0, length))) return length;
  }
  return 0;
}

/**
 * An answer, whole or still arriving, as the text to show and the items it
 * offers. A block is never shown: one that isn't finished or can't be read is
 * simply ignored.
 */
export function splitSuggestions(answer: string): { text: string; suggestions: PlannerSuggestion[] } {
  const found = new Map<string, PlannerSuggestion>();
  const result = (text: string) => ({ text: text.trimEnd(), suggestions: [...found.values()].slice(0, MAX_SUGGESTIONS) });

  let text = "";
  let rest = answer;
  for (let start = rest.indexOf(SUGGESTION_OPEN); start !== -1; start = rest.indexOf(SUGGESTION_OPEN)) {
    const before = rest.slice(0, start);
    const unfenced = withoutOpenFence(before);
    text += unfenced;
    const end = rest.indexOf(SUGGESTION_CLOSE, start);
    if (end === -1) return result(text);

    const suggestion = readBlock(rest.slice(start + SUGGESTION_OPEN.length, end));
    // By content, so that an item offered twice gets one card.
    if (suggestion) found.set(JSON.stringify(suggestion), suggestion);
    rest = rest.slice(end + SUGGESTION_CLOSE.length);
    if (unfenced !== before) rest = rest.replace(/^\s*```/, "");
  }

  const partial = partialMarkerLength(rest);
  return result(text + (partial ? withoutOpenFence(rest.slice(0, -partial)) : rest));
}

/**
 * The folder a suggested item belongs to; null is Home. The lecture it came from
 * decides, as for the scan's items. Without one, the course the model named, if
 * exactly one folder goes by that path or name.
 */
export function suggestionFolder(
  suggestion: PlannerSuggestion,
  context: ChatAnswerContext | null,
  recordings: readonly Pick<RecordingData, "id" | "folder_id">[],
  tree: FolderTree,
): string | null {
  const id = suggestion.source === null ? undefined : context?.sources[String(suggestion.source)];
  const lecture = recordings.find((recording) => recording.id === id);
  if (lecture) return lecture.folder_id ?? null;

  const { course } = suggestion;
  if (course === null) return null;
  const folders = [...tree.byId.values()];
  const labelled = folders.filter((folder) => folderLabel(pathTo(tree, folder.id).map((f) => f.name)) === course);
  const matches = labelled.length > 0 ? labelled : folders.filter((folder) => folder.name === course);
  return matches.length === 1 ? matches[0].id : null;
}

/** The item in the Planner that a suggestion already is. */
export interface SuggestionMatch {
  itemId: string;
  title: string;
}

type Wanted = Pick<PlannerSuggestion, "type" | "title" | "dueDate"> & { folderId: string | null };

/**
 * For each suggestion of one answer, the Planner item it already is, or null.
 * The rules are the scan's (match.ts): course, type and date, one item standing
 * for one suggestion at most. `items` are those the user can see, so a dismissed
 * one can be added again by asking for it.
 */
export function matchSuggestions(wanted: readonly Wanted[], items: readonly PlannerItem[]): (SuggestionMatch | null)[] {
  const existing = items.map(
    // A suggestion has no quote or proposal, so what those rules read doesn't matter.
    (item): ExistingItem => ({ ...item, dismissed: false, heardAt: 0 }),
  );
  const found = wanted.map(
    ({ type, title, dueDate }): ScanItem => ({ type, title, dueDate, dueTime: null, dateWords: null, quote: "", sameAs: null }),
  );

  const matches = new Map<ScanItem, ExistingItem>();
  // The scan compares one course at a time; courses can't take each other's items.
  for (const folderId of new Set(wanted.map((w) => w.folderId))) {
    const inCourse = found.filter((_, i) => wanted[i].folderId === folderId);
    for (const [item, old] of pairItems(inCourse, existing, [], { recordingId: "", folderId })) matches.set(item, old);
  }
  return found.map((item) => {
    const old = matches.get(item);
    return old ? { itemId: old.id, title: old.title } : null;
  });
}
