import { useMemo, useRef, useState } from "react";
import { UNREACHABLE } from "@/hooks/use-submit";
import { applyItemChange, type ItemChange, type PlannerData, type PlannerItem } from "@/lib/planner/view";
import type { ActionResult } from "@/server/actions/result";

/** One array, so that a Planner that couldn't be read doesn't look changed on every render. */
const NO_ITEMS: PlannerItem[] = [];

/**
 * The page's items with the changes still being saved already made to them.
 * Not `useOptimistic`: its transition would last as long as the save, and Next.js
 * updates the address in a transition, so no panel could open until it ended.
 */
export function useItemChanges(data: PlannerData | null, reread: () => void) {
  const [pending, setPending] = useState<{ key: number; change: ItemChange; saved: boolean }[]>([]);
  const [failure, setFailure] = useState<{ itemId: string; message: string } | null>(null);
  const lastKey = useRef(0);
  // Next.js stops queueing actions behind one in flight once the address changes,
  // and a tick and untick sent together could be saved the wrong way round.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // A new read holds what has been saved, so that no longer has to be laid over it.
  const [read, setRead] = useState(data);
  if (read !== data) {
    setRead(data);
    setPending((all) => all.filter((entry) => !entry.saved));
  }

  const items = useMemo(
    () => pending.reduce((list, { change }) => applyItemChange(list, change), data?.items ?? NO_ITEMS),
    [data, pending],
  );

  const inTurn = (action: () => Promise<ActionResult<unknown>>) => {
    const saving = queue.current.then(action);
    queue.current = saving.catch(() => {});
    return saving;
  };

  /** Shows the change, then saves it. Resolves with why it couldn't be saved, or null. */
  const save = async (change: ItemChange, action: () => Promise<ActionResult<unknown>>) => {
    const key = ++lastKey.current;
    setFailure(null);
    setPending((all) => [...all, { key, change, saved: false }]);

    let message: string | null;
    let answered = false;
    try {
      message = (await inTurn(action)).error ?? null;
      answered = true;
    } catch (error) {
      console.error("Failed to save a Planner change:", error);
      message = UNREACHABLE;
    }

    if (message === null) {
      setPending((all) => all.map((entry) => (entry.key === key ? { ...entry, saved: true } : entry)));
    } else {
      setPending((all) => all.filter((entry) => entry.key !== key));
      setFailure({ itemId: change.itemId, message });
    }
    // Also after a refusal: often the change was made somewhere else.
    if (answered) reread();
    return message;
  };

  /**
   * For a form, which stays open until it is saved: the change shows only then,
   * but without waiting for the new read. Throws if the server can't be reached.
   */
  const saveThenShow = async (change: ItemChange, action: () => Promise<ActionResult<unknown>>) => {
    setFailure(null);
    const message = (await inTurn(action)).error ?? null;
    if (message === null) {
      const key = ++lastKey.current;
      setPending((all) => [...all, { key, change, saved: true }]);
    }
    reread();
    return message;
  };

  return { items, failure, save, saveThenShow };
}
