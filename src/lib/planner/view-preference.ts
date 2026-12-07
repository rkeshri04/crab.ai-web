import { useSyncExternalStore } from "react";

export type PlannerView = "timeline" | "calendar";

const KEY = "crabai:planner-view";

const listeners = new Set<() => void>();
/** What was chosen on this page, so the switch still works where storage is blocked. */
let chosen: PlannerView | null = null;

function read(): PlannerView {
  if (chosen) return chosen;
  try {
    return localStorage.getItem(KEY) === "calendar" ? "calendar" : "timeline";
  } catch {
    return "timeline";
  }
}

export function setPlannerView(view: PlannerView) {
  chosen = view;
  try {
    localStorage.setItem(KEY, view);
  } catch {
    // Not remembered, which only matters on the next visit.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The timeline or the calendar, as last chosen in this browser. The server renders the timeline. */
export const usePlannerView = () => useSyncExternalStore(subscribe, read, (): PlannerView => "timeline");
