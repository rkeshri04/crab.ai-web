// Notices that the page stopped running for a while (the computer slept, or the
// browser froze the tab), by checking how late a regular timer fires. On an
// iPhone or iPad, being hidden is enough.

const TICK_MS = 2_000;
/** A visible page's timers run on time, so a delay this long means it wasn't running. */
export const VISIBLE_GAP_MS = 15_000;
/** Browsers slow a hidden page's timers to as little as once a minute. */
export const HIDDEN_GAP_MS = 75_000;

/** Whether a hidden page loses the microphone, as on iOS. An iPad says it is a Mac, but has a touch screen. */
export const losesMicWhenHidden = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * Watches until the returned function is called. `onGap` gets the two times
 * (milliseconds since the epoch) between which the page didn't run. With
 * `hiddenIsGap`, that is any time it was hidden, however short.
 */
export function watchForSleep(onGap: (fromMs: number, toMs: number) => void, hiddenIsGap = false): () => void {
  const hidden = () => document.visibilityState === "hidden";
  let hiddenSince: number | null = null;
  let lastCheck = Date.now();
  let hiddenSinceLastCheck = hidden();

  function check() {
    if (hiddenIsGap && hidden()) return; // reported as one gap, once the page is shown
    if (hiddenIsGap && hiddenSince !== null) {
      const from = hiddenSince;
      hiddenSince = null;
      hiddenSinceLastCheck = false;
      lastCheck = Date.now();
      return onGap(from, lastCheck);
    }
    const from = lastCheck;
    const limit = hiddenSinceLastCheck ? HIDDEN_GAP_MS : VISIBLE_GAP_MS;
    lastCheck = Date.now();
    hiddenSinceLastCheck = hidden();
    if (lastCheck - from > limit) onGap(from, lastCheck);
  }

  // Checks as soon as the page is shown again, without waiting for the timer.
  const onVisibilityChange = () => {
    if (hidden()) {
      hiddenSinceLastCheck = true;
      hiddenSince ??= Date.now();
    } else check();
  };

  const timer = window.setInterval(check, TICK_MS);
  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
