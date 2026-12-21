"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { PageFrame } from "@/components/layout/PageFrame";
import { AddItemDialog } from "@/components/planner/AddItemDialog";
import { Calendar } from "@/components/planner/Calendar";
import { CourseFilter } from "@/components/planner/CourseFilter";
import { ItemDetails } from "@/components/planner/ItemDetails";
import { PlannerHeader } from "@/components/planner/PlannerHeader";
import { PlannerStatus } from "@/components/planner/PlannerStatus";
import { Timeline } from "@/components/planner/Timeline";
import { ViewSwitch } from "@/components/planner/ViewSwitch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useUserData } from "@/context/UserDataContext";
import { useIsClient } from "@/hooks/use-is-client";
import { useSubmit } from "@/hooks/use-submit";
import { checkLectures } from "@/lib/planner/check";
import { localDate } from "@/lib/planner/dates";
import { hintsByExam, itemsInCourse, needsReview, toTimeline, type PlannerData, type PlannerItem } from "@/lib/planner/view";
import { setPlannerView, usePlannerView } from "@/lib/planner/view-preference";
import { PLANNER_HREF, plannerItemHref } from "@/lib/routes";
import type { NewPlannerItemInput } from "@/lib/validation";
import {
  addPlannerItem,
  checkLecture,
  deletePlannerItem,
  editPlannerItem,
  resolvePlannerProposal,
  reviewPlannerItem,
  setPlannerItemDone,
} from "@/server/actions/planner";
import type { ActionResult } from "@/server/actions/result";

/** How often the page looks again while a lecture is being checked. */
const POLL_MS = 5_000;

interface PlannerScreenProps {
  /** Null if the Planner couldn't be read. */
  data: PlannerData | null;
  loadError: string | null;
}

/** The Planner page, wired to the router and the Server Actions. */
export function PlannerScreen({ data, loadError }: PlannerScreenProps) {
  const router = useRouter();
  const { folderTree } = useUserData();
  // What is overdue, and which day a lecture was, depend on the viewer's clock.
  const isClient = useIsClient();
  const rowAction = useSubmit();
  const [isReading, startReading] = useTransition();
  const [notice, setNotice] = useState("");
  const [chosenCourse, setCourse] = useState<string | null>(null);
  const view = usePlannerView();
  const [chosenDay, setDay] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ key: number; open: boolean } | null>(null);
  const [progress, setProgress] = useState<{ at: number; total: number } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The item to focus once the page has been read again, as a change moves or removes its row. */
  const focusNext = useRef<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const left = useRef(false);

  // The open item is in the address, so that a link can open it.
  const openId = useSearchParams().get("item");
  const [shownId, setShownId] = useState(openId);
  if (openId && openId !== shownId) setShownId(openId);
  const show = (url: string) => window.history.replaceState(null, "", url);

  const course = chosenCourse && folderTree.byId.has(chosenCourse) ? chosenCourse : null;
  const timeZone = isClient ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
  const today = timeZone ? localDate(new Date().toISOString(), timeZone) : null;
  const items = itemsInCourse(data?.items ?? [], folderTree, course);
  const hints = timeZone && data ? hintsByExam(data.items, data.hints, folderTree, timeZone) : new Map<string, PlannerData["hints"]>();
  const shown = data?.items.find((item) => item.id === shownId);
  // Until a day is chosen: that of the item a link opened, so that its row is there to go back to.
  const day = chosenDay ?? shown?.dueDate ?? today;

  /** The row of an item, or the heading when there is none to be seen. */
  const focusItem = (itemId: string | null) => {
    const row = itemId ? document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`) : null;
    row?.focus();
    if (!row || document.activeElement !== row) heading.current?.focus();
  };

  useEffect(() => {
    if (focusNext.current === null) return;
    // An open panel keeps the focus; closing it looks for the row again.
    if (!openId) focusItem(focusNext.current);
    focusNext.current = null;
    // Only a new read moves a row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  // A scan started after saving finishes on its own, so look again until it has.
  const checking = data?.checking ?? 0;
  useEffect(() => {
    if (checking === 0) return;
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [checking, router]);

  /** Runs a change and reads the page again, also after a failure: often it was made somewhere else. */
  const change = async (action: () => Promise<ActionResult<unknown>>) => {
    const result = await action();
    startReading(() => router.refresh());
    return result.error ?? null;
  };

  /** `movesTo` is the new date of a change that gives one, which the calendar follows. */
  const fromPanel = async (itemId: string, action: () => Promise<ActionResult<unknown>>, movesTo?: string | null) => {
    focusNext.current = itemId;
    const failure = await change(action);
    if (failure === null && movesTo) setDay(movesTo);
    return failure;
  };

  const fromRow = async (item: PlannerItem, said: string, action: () => Promise<ActionResult<unknown>>) => {
    setNotice("");
    await rowAction.submit(async () => {
      focusNext.current = item.id;
      const failure = await change(action);
      if (failure === null) setNotice(`${said} “${item.title}”.`);
      return failure;
    });
  };

  const check = async () => {
    if (!data || !timeZone || progress) return;
    setCheckError(null);
    const total = data.unchecked.length;
    setProgress({ at: 1, total });
    const failure = await checkLectures(
      data.unchecked,
      async (recordingId) => {
        try {
          const result = await checkLecture({ recordingId, timeZone });
          if (!left.current) router.refresh();
          return result.error ?? null;
        } catch (error) {
          console.error("Failed to check a lecture:", error);
          return "Couldn't reach the server. Check your connection.";
        }
      },
      { onStart: (at) => setProgress({ at, total }), stopped: () => left.current },
    );
    setProgress(null);
    setCheckError(failure);
  };

  const add = async (input: NewPlannerItemInput) => {
    const result = await addPlannerItem(input);
    if (result.error !== undefined) return result.error;
    startReading(() => router.refresh());
    if (input.dueDate) setDay(input.dueDate);
    return null;
  };

  const busy = rowAction.isSubmitting || isReading;
  const { groups, done } = today ? toTimeline(items, today) : { groups: [], done: [] };
  const error = loadError ?? rowAction.error ?? checkError;
  /** What the timeline and the calendar both need for their rows. */
  const rows = {
    disabled: busy,
    courseOf: (item: PlannerItem) => (item.folderId ? (folderTree.byId.get(item.folderId)?.name ?? null) : null),
    hintCountOf: (item: PlannerItem) => hints.get(item.id)?.length ?? 0,
    onOpen: (item: PlannerItem) => show(plannerItemHref(item.id)),
    onReview: (item: PlannerItem, status: "confirmed" | "dismissed") =>
      fromRow(item, status === "confirmed" ? "Confirmed" : "Dismissed", () => reviewPlannerItem({ itemId: item.id, status })),
    onDone: (item: PlannerItem, isDone: boolean) =>
      fromRow(item, isDone ? "Marked as done:" : "Marked as not done:", () => setPlannerItemDone({ itemId: item.id, done: isDone })),
  };

  return (
    <PageFrame
      className="max-w-5xl"
      header={
        <PlannerHeader
          headingRef={heading}
          actions={
            data && (
              <>
                <CourseFilter tree={folderTree} value={course} onChange={setCourse} />
                <ViewSwitch value={view} onChange={setPlannerView} />
                <Button ref={addButton} onClick={() => setAdding((previous) => ({ key: (previous?.key ?? 0) + 1, open: true }))}>
                  <Plus aria-hidden />
                  Add
                </Button>
              </>
            )
          }
        >
          {data && (
            <PlannerStatus
              toReview={items.filter(needsReview).length}
              unchecked={data.unchecked.length}
              checking={data.checking}
              progress={progress}
              onCheck={check}
            />
          )}
        </PlannerHeader>
      }
    >
      {/* Always there, so that screen readers announce what appears in it. */}
      <p role="status" className="sr-only">
        {notice}
      </p>

      {error && (
        <Alert className="mb-4" variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {data && openId && !data.items.some((item) => item.id === openId) && !isReading && (
        <p className="mb-4 rounded-lg border border-border bg-card p-4 text-sm">That item isn&apos;t in your Planner.</p>
      )}

      {data && today && items.length === 0 && (
        <p className="rounded-lg border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
          {course
            ? "Nothing planned for this course."
            : "Nothing planned yet. Exams, quizzes and assignments mentioned in your lectures show up here, and you can add your own."}
        </p>
      )}

      {today &&
        day &&
        (view === "calendar" ? (
          <Calendar items={items} today={today} day={day} onChooseDay={setDay} {...rows} />
        ) : (
          <Timeline groups={groups} done={done} today={today} {...rows} />
        ))}

      {shown && (
        <ItemDetails
          key={shown.id}
          open={openId === shown.id}
          item={shown}
          hints={hints.get(shown.id) ?? []}
          tree={folderTree}
          disabled={isReading}
          onClose={() => show(PLANNER_HREF)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusItem(shown.id);
          }}
          onSave={(input) => fromPanel(shown.id, () => editPlannerItem({ ...input, itemId: shown.id }), input.dueDate)}
          onReview={(status) => fromPanel(shown.id, () => reviewPlannerItem({ itemId: shown.id, status }))}
          onDone={(isDone) => fromPanel(shown.id, () => setPlannerItemDone({ itemId: shown.id, done: isDone }))}
          onProposal={(accept) =>
            fromPanel(shown.id, () => resolvePlannerProposal({ itemId: shown.id, accept }), accept ? shown.proposal?.dueDate : null)
          }
          onDelete={() => fromPanel(shown.id, () => deletePlannerItem({ itemId: shown.id }))}
        />
      )}

      {adding && (
        <AddItemDialog
          key={adding.key}
          tree={folderTree}
          folderId={course}
          onAdd={add}
          control={{
            open: adding.open,
            onClose: () => setAdding((previous) => previous && { ...previous, open: false }),
            onCloseAutoFocus: (event) => {
              event.preventDefault();
              addButton.current?.focus();
            },
          }}
        />
      )}
    </PageFrame>
  );
}
