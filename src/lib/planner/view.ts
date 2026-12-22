import { z } from "zod";
import { descendantsOf, type FolderTree } from "@/lib/folder-tree";
import { DAY_MS, localDate, toTime } from "./dates";
import { proposalSource } from "./match";
import type { PlannerType } from "./result";

/**
 * The Planner as its page shows it: which rows are visible, the timeline's
 * groups, the course filter and which exam each hint belongs to. Dates are
 * "YYYY-MM-DD" with no time zone, so they compare as text.
 */

export const TYPE_LABELS: Record<PlannerType, string> = { exam: "Exam", quiz: "Quiz", assignment: "Assignment", prep: "Prep" };

export interface LectureLink {
  recordingId: string;
  title: string;
}

/** A different date a later lecture gave, waiting for the user. */
export interface PlannerProposal {
  dueDate: string;
  /** "HH:MM"; null keeps the item's own time. */
  dueTime: string | null;
  quote: string | null;
  source: LectureLink;
}

export interface PlannerItem {
  id: string;
  type: PlannerType;
  title: string;
  dueDate: string | null;
  /** "HH:MM". */
  dueTime: string | null;
  /** What the lecturer said about when. */
  dateWords: string | null;
  notes: string | null;
  suggested: boolean;
  doneAt: string | null;
  /** The course. Null is Home. */
  folderId: string | null;
  /**
   * The lecture it was found in, also while that lecture is in Trash: its folder
   * is the course then, so the user can't choose another.
   */
  recordingId: string | null;
  /** Null for an added item, and once the lecture is in Trash or deleted. */
  source: LectureLink | null;
  quote: string | null;
  proposal: PlannerProposal | null;
}

export interface PlannerHint {
  id: string;
  text: string;
  quote: string;
  folderId: string | null;
  source: LectureLink;
  /** When the lecture was recorded. */
  heardAt: string;
}

export interface PlannerData {
  items: PlannerItem[];
  hints: PlannerHint[];
  /** Saved lectures no scan has finished for, oldest first. */
  unchecked: string[];
  /** How many are being checked right now. */
  checking: number;
}

interface LectureRow {
  title: string;
  folder_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

/** The lecture columns read with an item or a hint. */
export const PLANNER_LECTURE = "recordings(title, folder_id, created_at, deleted_at)";
/** What to select from planner_items for an ItemRow. */
export const PLANNER_ITEM_COLUMNS =
  `id, type, title, due_date, due_time, date_words, notes, status, done_at, folder_id, recording_id, quote, proposed, ${PLANNER_LECTURE}` as const;

export interface ItemRow {
  id: string;
  type: string;
  title: string;
  due_date: string | null;
  due_time: string | null;
  date_words: string | null;
  notes: string | null;
  status: string;
  done_at: string | null;
  folder_id: string | null;
  recording_id: string | null;
  quote: string | null;
  proposed: unknown;
  recordings: LectureRow | null;
}

export interface HintRow {
  id: string;
  text: string;
  quote: string;
  recording_id: string;
  recordings: LectureRow | null;
}

/** A saved lecture that isn't in Trash, with its scan if it has one. */
export interface ScanStateRow {
  id: string;
  planner_scans: { started_at: string; finished_at: string | null } | null;
}

/** A lecture that has a proposal waiting. */
export interface ProposingRow {
  id: string;
  title: string;
  deleted_at: string | null;
}

/** As long as claim_planner_scan() holds a claim that was never finished. */
const CLAIM_MS = 5 * 60_000;

const proposalSchema = z.object({
  due_date: z.iso.date(),
  due_time: z.string().nullable().catch(null),
  quote: z.string().nullable().catch(null),
});

const clock = (time: string | null) => time?.slice(0, 5) ?? null;

function toProposal(row: ItemRow, lectures: ReadonlyMap<string, ProposingRow>): PlannerProposal | null {
  const id = proposalSource(row.proposed);
  const lecture = id ? lectures.get(id) : undefined;
  // Hidden while the lecture that said it is in Trash.
  if (!lecture || lecture.deleted_at) return null;
  const parsed = proposalSchema.safeParse(row.proposed);
  if (!parsed.success) return null;
  const { due_date: dueDate, due_time, quote } = parsed.data;
  const dueTime = clock(due_time);
  // Nothing to ask once the item already says the same.
  if (dueDate === row.due_date && (dueTime === null || dueTime === clock(row.due_time))) return null;
  return { dueDate, dueTime, quote, source: { recordingId: lecture.id, title: lecture.title } };
}

/**
 * The items the user can see. Dismissed ones never show. While a lecture is in
 * Trash its suggestions don't either, and what stays loses its quote, link and
 * proposal: what deleting it for good would remove.
 */
export function toPlannerItems(rows: readonly ItemRow[], proposingLectures: readonly ProposingRow[]): PlannerItem[] {
  const proposing = new Map(proposingLectures.map((lecture) => [lecture.id, lecture]));

  return rows.flatMap((row): PlannerItem[] => {
    const trashed = Boolean(row.recordings?.deleted_at);
    const suggested = row.status === "suggested";
    if (row.status === "dismissed" || (suggested && trashed)) return [];
    const linked = row.recording_id && row.recordings && !trashed;
    return [
      {
        id: row.id,
        // The database allows no other types.
        type: row.type as PlannerType,
        title: row.title,
        dueDate: row.due_date,
        dueTime: clock(row.due_time),
        dateWords: row.date_words,
        notes: row.notes,
        suggested,
        doneAt: row.done_at,
        folderId: row.recording_id ? (row.recordings?.folder_id ?? null) : row.folder_id,
        recordingId: row.recording_id,
        source: linked ? { recordingId: row.recording_id!, title: row.recordings!.title } : null,
        quote: trashed ? null : row.quote,
        proposal: toProposal(row, proposing),
      },
    ];
  });
}

/** What the page shows of the rows; a lecture in Trash hides its hints too. */
export function toPlannerData(
  rows: { items: readonly ItemRow[]; hints: readonly HintRow[]; lectures: readonly ScanStateRow[]; proposing: readonly ProposingRow[] },
  now: number,
): PlannerData {
  const items = toPlannerItems(rows.items, rows.proposing);

  const hints = rows.hints.flatMap((row): PlannerHint[] => {
    const lecture = row.recordings;
    if (!lecture || lecture.deleted_at) return [];
    return [
      {
        id: row.id,
        text: row.text,
        quote: row.quote,
        folderId: lecture.folder_id,
        source: { recordingId: row.recording_id, title: lecture.title },
        heardAt: lecture.created_at,
      },
    ];
  });

  const running = (scan: ScanStateRow["planner_scans"]) =>
    scan !== null && scan.finished_at === null && now - Date.parse(scan.started_at) < CLAIM_MS;
  const unfinished = rows.lectures.filter((lecture) => !lecture.planner_scans?.finished_at);

  return {
    items,
    hints,
    // Read newest first; checked oldest first, so that a later lecture's new date
    // is proposed over the earlier one.
    unchecked: unfinished.filter((lecture) => !running(lecture.planner_scans)).map((lecture) => lecture.id).reverse(),
    checking: unfinished.filter((lecture) => running(lecture.planner_scans)).length,
  };
}

/** The items of a course and its subfolders; null is every course. */
export function itemsInCourse(items: readonly PlannerItem[], tree: FolderTree, folderId: string | null): PlannerItem[] {
  if (folderId === null) return [...items];
  const ids = new Set([folderId, ...descendantsOf(tree, folderId).map((folder) => folder.id)]);
  return items.filter((item) => item.folderId !== null && ids.has(item.folderId));
}

/** Waiting for the user: a suggestion, or a proposed date. */
export const needsReview = (item: PlannerItem) => item.suggested || item.proposal !== null;

export type GroupKey = "overdue" | "this_week" | "next_week" | "later" | "no_date";

export interface TimelineGroup {
  key: GroupKey;
  label: string;
  items: PlannerItem[];
}

const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "this_week", label: "This week" },
  { key: "next_week", label: "Next week" },
  { key: "later", label: "Later" },
  { key: "no_date", label: "No date" },
];

/** The Sunday ending the week of `date`, as weeks start on Monday. */
function endOfWeek(date: string, weeksLater = 0): string {
  const time = toTime(date);
  const toSunday = (7 - new Date(time).getUTCDay()) % 7;
  return new Date(time + (toSunday + 7 * weeksLater) * DAY_MS).toISOString().slice(0, 10);
}

/** A change the page shows before it has read the items again. */
export type ItemChange = { itemId: string } & (
  | { doneAt: string | null }
  /** "dismissed" also stands for deleting: either way the item is gone. */
  | { status: "confirmed" | "dismissed" }
  /** The answer to a proposed date. */
  | { accept: boolean }
  /** What the form saved. */
  | { edit: Partial<Pick<PlannerItem, "type" | "title" | "dueDate" | "dueTime" | "notes" | "folderId" | "doneAt">> }
);

/** The items as they are once the change is saved. */
export function applyItemChange(items: readonly PlannerItem[], change: ItemChange): PlannerItem[] {
  return items.flatMap((item) => {
    if (item.id !== change.itemId) return [item];
    if ("doneAt" in change) return [{ ...item, doneAt: change.doneAt }];
    if ("status" in change) return change.status === "dismissed" ? [] : [{ ...item, suggested: false }];
    // The database confirms a suggestion that is edited.
    if ("edit" in change) return [{ ...item, ...change.edit, suggested: false }];
    const { proposal } = item;
    if (!proposal) return [item];
    const due = change.accept ? { dueDate: proposal.dueDate, dueTime: proposal.dueTime ?? item.dueTime } : {};
    // As resolve_planner_proposal does: either answer also confirms a suggestion.
    return [{ ...item, ...due, suggested: false, proposal: null }];
  });
}

/** Soonest first; on one day, the timed ones before those without a time. */
export const byDue = (a: PlannerItem, b: PlannerItem) =>
  (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || (a.dueTime ?? "99").localeCompare(b.dueTime ?? "99") || a.title.localeCompare(b.title);

/** The timeline on `today`: the groups that hold something, and what is done, most recent first. */
export function toTimeline(items: readonly PlannerItem[], today: string): { groups: TimelineGroup[]; done: PlannerItem[] } {
  const [thisWeek, nextWeek] = [endOfWeek(today), endOfWeek(today, 1)];
  const keyOf = ({ dueDate }: PlannerItem): GroupKey => {
    if (dueDate === null) return "no_date";
    if (dueDate < today) return "overdue";
    if (dueDate <= thisWeek) return "this_week";
    return dueDate <= nextWeek ? "next_week" : "later";
  };

  const open = items.filter((item) => !item.doneAt).sort(byDue);
  const groups = GROUPS.map((group) => ({ ...group, items: open.filter((item) => keyOf(item) === group.key) }));
  return {
    groups: groups.filter((group) => group.items.length > 0),
    done: items.filter((item) => item.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)),
  };
}

/**
 * The hints of each exam, by its id. A hint is about the first exam of its course
 * on or after the day it was said, so that what was said after the midterm goes
 * to the final; with no such date, about the course's undated exams. An exam's
 * course includes its subfolders. Home is no course, so there a hint only goes
 * to an exam found in the same lecture.
 */
export function hintsByExam(
  items: readonly PlannerItem[],
  hints: readonly PlannerHint[],
  tree: FolderTree,
  timeZone: string,
): Map<string, PlannerHint[]> {
  const exams = items.filter((item) => item.type === "exam");
  const courses = new Map(
    exams.flatMap((exam) =>
      exam.folderId ? [[exam.folderId, new Set([exam.folderId, ...descendantsOf(tree, exam.folderId).map((f) => f.id)])]] : [],
    ),
  );

  const result = new Map<string, PlannerHint[]>();
  for (const hint of hints) {
    const related = exams.filter((exam) =>
      exam.folderId
        ? hint.folderId !== null && courses.get(exam.folderId)!.has(hint.folderId)
        : exam.recordingId === hint.source.recordingId,
    );
    const heard = localDate(hint.heardAt, timeZone);
    const next = related.flatMap((exam) => (exam.dueDate && exam.dueDate >= heard ? [exam.dueDate] : [])).sort()[0];
    for (const exam of related.filter((exam) => (next ? exam.dueDate === next : exam.dueDate === null))) {
      result.set(exam.id, [...(result.get(exam.id) ?? []), hint]);
    }
  }
  return result;
}

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(toTime(date));

/** The two lines beside a row, such as "Thu" and "Jan 15". Another year is named. */
export function dayLabel(date: string, today: string): { weekday: string; day: string } {
  const year = date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  return { weekday: format(date, { weekday: "short" }), day: format(date, { month: "short", day: "numeric", year }) };
}

/** "17:00" as "5:00 PM". */
export function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** "Fri, Jan 16, 2026 at 5:00 PM", or "No date". */
export function describeDue(date: string | null, time: string | null): string {
  if (!date) return "No date";
  const day = format(date, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return time ? `${day} at ${formatTime(time)}` : day;
}
