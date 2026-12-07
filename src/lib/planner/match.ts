import { normalizeForMatch, overlaps } from "./quote";
import type { PlannerType, ScanItem } from "./result";

/**
 * Compares what a scan found with what the Planner already holds, so nothing is
 * added twice and a moved date is proposed instead of written over the old one.
 * finish_planner_scan() stores the outcome but compares nothing itself.
 */

/** How many existing items the model is shown (the worker accepts no more). */
export const MAX_UPCOMING = 100;

/** A planner_items row as the scan reads it, with the lecture it came from. */
export interface PlannerRow {
  id: string;
  type: string;
  title: string;
  due_date: string | null;
  due_time: string | null;
  status: string;
  folder_id: string | null;
  recording_id: string | null;
  quote: string | null;
  proposed: unknown;
  created_at: string;
  recordings: { folder_id: string | null; created_at: string; deleted_at: string | null } | null;
}

export interface ExistingItem {
  id: string;
  type: PlannerType;
  title: string;
  dueDate: string | null;
  /** "HH:MM". */
  dueTime: string | null;
  /** The course: its lecture's folder, or its own once that lecture is gone. */
  folderId: string | null;
  dismissed: boolean;
  recordingId: string | null;
  quote: string | null;
  /**
   * How recent what it says is: the start of the latest lecture behind it, or
   * when the user added it. An older lecture has nothing newer to propose.
   */
  heardAt: number;
}

export interface ScanProposal {
  itemId: string;
  quote: string;
  dateWords: string | null;
  dueDate: string;
  dueTime: string | null;
}

/** The recording whose proposal an item is waiting on, if any. */
export function proposalSource(proposed: unknown): string | null {
  if (!proposed || typeof proposed !== "object" || !("recording_id" in proposed)) return null;
  return typeof proposed.recording_id === "string" ? proposed.recording_id : null;
}

/**
 * The rows a scan of `recordingId` is compared with. Left out are the
 * suggestions finish_planner_scan() is about to replace (matching one would drop
 * the item with it) and those hidden because their lecture is in Trash.
 * `proposedAt` gives the start of each lecture that has a proposal waiting.
 */
export function toExistingItems(
  rows: readonly PlannerRow[],
  recordingId: string,
  proposedAt: ReadonlyMap<string, string> = new Map(),
): ExistingItem[] {
  return rows.flatMap((row): ExistingItem[] => {
    const source = proposalSource(row.proposed);
    if (row.status === "suggested") {
      const replaced = row.recording_id === recordingId && (row.proposed === null || source === recordingId);
      if (replaced || row.recordings?.deleted_at) return [];
    }
    const proposal = source ? proposedAt.get(source) : undefined;
    return [
      {
        id: row.id,
        // The database allows no other types.
        type: row.type as PlannerType,
        title: row.title,
        dueDate: row.due_date,
        dueTime: row.due_time?.slice(0, 5) ?? null,
        folderId: row.recording_id ? (row.recordings?.folder_id ?? null) : row.folder_id,
        dismissed: row.status === "dismissed",
        recordingId: row.recording_id,
        quote: row.quote,
        heardAt: Math.max(Date.parse(row.recordings?.created_at ?? row.created_at), proposal ? Date.parse(proposal) : 0),
      },
    ];
  });
}

/** The items to show the model: this course's first, then the others, each in the order given. */
export function upcomingItems(existing: readonly ExistingItem[], folderId: string | null): ExistingItem[] {
  const other = (item: ExistingItem) => Number(item.folderId !== folderId);
  return [...existing].sort((a, b) => other(a) - other(b)).slice(0, MAX_UPCOMING);
}

export interface ScannedLecture {
  recordingId: string;
  folderId: string | null;
  /** When it was recorded. */
  recordedAt: string;
}

/** What this lecture already said, heard again by a later scan of it. */
const repeated = (item: ScanItem, old: ExistingItem, recordingId: string) =>
  old.recordingId === recordingId && old.quote !== null && overlaps(item.quote, old.quote);

/**
 * Which of the found items the Planner already has, and as what. Also decides
 * whether chat offers to add an item (suggestion.ts).
 */
export function pairItems(
  found: readonly ScanItem[],
  existing: readonly ExistingItem[],
  listed: readonly ExistingItem[],
  lecture: Pick<ScannedLecture, "recordingId" | "folderId">,
): Map<ScanItem, ExistingItem> {
  const sameCourseAndType = (item: ScanItem, old: ExistingItem) => item.type === old.type && old.folderId === lecture.folderId;
  const sameTitle = (item: ScanItem, old: ExistingItem) => normalizeForMatch(item.title) === normalizeForMatch(old.title);
  const sameDate = (item: ScanItem, old: ExistingItem) => item.dueDate !== null && item.dueDate === old.dueDate;

  // Surest first, over all items, so a loose match can't take another's partner.
  const rules: ((item: ScanItem, old: ExistingItem) => boolean)[] = [
    (item, old) => item.sameAs !== null && listed[item.sameAs - 1]?.id === old.id,
    (item, old) => sameCourseAndType(item, old) && item.dueDate === old.dueDate && sameTitle(item, old),
    (item, old) => item.type === old.type && item.dueDate === old.dueDate && repeated(item, old, lecture.recordingId),
    (item, old) => item.type === old.type && repeated(item, old, lecture.recordingId),
    // Without a folder there is no course to go by, and a date alone could join
    // two classes' work, so the names must agree too.
    (item, old) =>
      sameCourseAndType(item, old) && sameDate(item, old) && (lecture.folderId !== null || overlaps(item.title, old.title)),
  ];

  // Each existing item stands for one found item at most.
  const free = new Set(existing);
  const matches = new Map<ScanItem, ExistingItem>();
  for (const rule of rules) {
    for (const item of found) {
      if (matches.has(item)) continue;
      const old = [...free].find((candidate) => rule(item, candidate));
      if (!old) continue;
      matches.set(item, old);
      free.delete(old);
    }
  }
  return matches;
}

/**
 * The found items that are new, and the date changes to propose. `listed` is
 * what the model was shown, which its `sameAs` counts into.
 */
export function matchScan(
  found: readonly ScanItem[],
  existing: readonly ExistingItem[],
  listed: readonly ExistingItem[],
  lecture: ScannedLecture,
): { items: ScanItem[]; proposals: ScanProposal[] } {
  const matches = pairItems(found, existing, listed, lecture);
  const recordedAt = Date.parse(lecture.recordedAt);
  const proposals = [...matches].flatMap(([item, old]): ScanProposal[] => {
    const { quote, dateWords, dueDate, dueTime } = item;
    if (!dueDate || old.dismissed || recordedAt < old.heardAt || repeated(item, old, lecture.recordingId)) return [];
    // A time that wasn't said changes nothing.
    if (dueDate === old.dueDate && (dueTime === null || dueTime === old.dueTime)) return [];
    return [{ itemId: old.id, quote, dateWords, dueDate, dueTime }];
  });

  return { items: found.filter((item) => !matches.has(item)), proposals };
}
