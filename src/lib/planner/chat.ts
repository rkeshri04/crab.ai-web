import { CHAT_PLANNER_BUDGET, folderLabel, weightedLength } from "@/lib/chat/chat-context";
import { descendantsOf, pathTo, type FolderTree } from "@/lib/folder-tree";
import type { ChatMention } from "@/lib/validation";
import { DAY_MS, toDate, toTime } from "./dates";
import { byDue, dayLabel, TYPE_LABELS, type PlannerItem } from "./view";

/**
 * The Planner as a question across recordings sends it: today's date and a line
 * for each item the question covers.
 */

/** How long an item stays in chat after its date, for "what did I just miss?". */
export const CHAT_PASSED_DAYS = 14;
/** Room for the lines before the items. */
const HEADING_ROOM = 200;

/** The earliest due date chat is told about. */
export const passedFrom = (today: string) => toDate(toTime(today) - CHAT_PASSED_DAYS * DAY_MS);

/**
 * Follows the mentions like the lectures do: a folder covers its subfolders, a
 * recording what was found in it. A mention that is gone covers nothing.
 */
function inScope(items: readonly PlannerItem[], tree: FolderTree, mentions: readonly ChatMention[]): readonly PlannerItem[] {
  if (mentions.length === 0) return items;
  const folders = new Set(
    mentions
      .filter((m) => m.type === "folder" && tree.byId.has(m.id))
      .flatMap((m) => [m.id, ...descendantsOf(tree, m.id).map((folder) => folder.id)]),
  );
  const recordings = new Set(mentions.filter((m) => m.type === "recording").map((m) => m.id));
  return items.filter(
    (item) => (item.folderId !== null && folders.has(item.folderId)) || (item.source !== null && recordings.has(item.source.recordingId)),
  );
}

/** Titles and the lecturer's words are free text: a line break would start a line of its own. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

const withWeekday = (date: string, today: string) => `${dayLabel(date, today).weekday} ${date}`;

function itemLine(item: PlannerItem, tree: FolderTree, today: string): string {
  const { dueDate, dueTime, dateWords, proposal } = item;
  const due = dueDate
    ? `${withWeekday(dueDate, today)}${dueTime ? ` ${dueTime}` : ""}`
    : `no date${dateWords ? ` (the lecturer said "${oneLine(dateWords)}")` : ""}`;
  const notes = [
    item.doneAt ? "done" : dueDate && dueDate < today && "overdue",
    item.suggested && "suggested, not checked by the student yet",
    proposal &&
      `a later lecture gave ${withWeekday(proposal.dueDate, today)}${proposal.dueTime ? ` ${proposal.dueTime}` : ""} instead, which the student hasn't accepted yet`,
  ];
  const path = pathTo(tree, item.folderId).map((folder) => folder.name);
  // A bare "Home" reads to the model as where the item takes place.
  const course = path.length > 0 ? oneLine(folderLabel(path)) : "no course";
  return [`- ${due}`, TYPE_LABELS[item.type], oneLine(item.title), course, ...notes].filter(Boolean).join(" | ");
}

/**
 * `items` are those the user can see. Sent are the upcoming ones, those that
 * passed lately and the undated ones still open. Over the budget the soonest are
 * kept first, then the latest passed, then the undated.
 */
export function plannerSection({
  items,
  tree,
  mentions,
  today,
}: {
  items: readonly PlannerItem[];
  tree: FolderTree;
  mentions: readonly ChatMention[];
  /** The asker's local date, YYYY-MM-DD. */
  today: string;
}): string {
  const from = passedFrom(today);
  const covered = [...inScope(items, tree, mentions)].sort(byDue);
  const upcoming = covered.filter((item) => item.dueDate !== null && item.dueDate >= today);
  const passed = covered.filter((item) => item.dueDate !== null && item.dueDate >= from && item.dueDate < today);
  const undated = covered.filter((item) => item.dueDate === null && !item.doneAt);
  const wanted = [...upcoming, ...[...passed].reverse(), ...undated];

  const lines = new Map<PlannerItem, string>();
  let size = HEADING_ROOM;
  for (const item of wanted) {
    const line = itemLine(item, tree, today);
    size += weightedLength(line) + 1;
    if (size > CHAT_PLANNER_BUDGET) break;
    lines.set(item, line);
  }

  const count =
    wanted.length === 0
      ? "No items."
      : lines.size < wanted.length
        ? `Items: ${wanted.length}. Only ${lines.size} are listed.`
        : `Items: ${wanted.length}.`;
  // In date order, undated last, as the Planner page has them.
  const listed = [...passed, ...upcoming, ...undated].flatMap((item) => lines.get(item) ?? []);
  return [
    `Today is ${new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(toTime(today))}, ${today}.`,
    `Items dated before ${from} are not listed.`,
    count,
    ...listed,
  ].join("\n");
}
