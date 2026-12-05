// Notices that the page stopped running for a while (the computer slept, or the
// browser froze the tab), by checking how late a regular timer fires.

const TICK_MS = 2_000;
/** A visible page's timers run on time, so a delay this long means it wasn't running. */
export const VISIBLE_GAP_MS = 15_000;
/** Browsers slow a hidden page's timers to as little as once a minute. */
export const HIDDEN_GAP_MS = 75_000;

/**
 * Watches until the returned function is called. `onGap` gets the two times
 * (milliseconds since the epoch) between which the page didn't run.
 */
export function watchForSleep(onGap: (fromMs: number, toMs: number) => void): () => void {
  const hidden = () => document.visibilityState === "hidden";
  let lastCheck = Date.now();
  let hiddenSinceLastCheck = hidden();

  function check() {
    const from = lastCheck;
    const limit = hiddenSinceLastCheck ? HIDDEN_GAP_MS : VISIBLE_GAP_MS;
    lastCheck = Date.now();
    hiddenSinceLastCheck = hidden();
    if (lastCheck - from > limit) onGap(from, lastCheck);
  }

  // Checks as soon as the page is shown again, without waiting for the timer.
  const onVisibilityChange = () => {
    if (hidden()) hiddenSinceLastCheck = true;
    else check();
  };

  const timer = window.setInterval(check, TICK_MS);
  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
