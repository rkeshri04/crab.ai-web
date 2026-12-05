import { useCallback, useEffect, useState } from "react";

/** Marks the extra history entry that catches the Back button. */
const GUARD_KEY = "crabRecordingGuard";

function pushGuardEntry() {
  // A copy of the current entry (same URL, Next.js router state included).
  if (!window.history.state?.[GUARD_KEY]) {
    window.history.pushState({ ...window.history.state, [GUARD_KEY]: true }, "");
  }
}

/**
 * Warns before the user leaves a live recording:
 *  - closing, reloading or navigating to another site shows the browser's own prompt;
 *  - the Back button lands on a copy of this page and sets `leaveRequested`, so
 *    the screen can ask. `stay()` re-arms the guard; to leave, replace the route.
 */
export function useLeaveGuard() {
  const [leaveRequested, setLeaveRequested] = useState(false);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // older browsers need this to show the prompt
    };
    const onPopState = () => {
      if (!window.history.state?.[GUARD_KEY]) setLeaveRequested(true);
    };

    pushGuardEntry();
    window.addEventListener("beforeunload", warn);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // Pushed from a click, so browsers don't skip the entry on the next Back.
  const stay = useCallback(() => {
    pushGuardEntry();
    setLeaveRequested(false);
  }, []);

  return { leaveRequested, stay };
}
