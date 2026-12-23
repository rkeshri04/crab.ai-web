// Keeps the screen, and so the computer, awake during a recording with the
// Screen Wake Lock API. A web page can only hold the lock while it is visible,
// and it can't stop sleep from closing the lid, choosing Sleep or a flat battery.

export type ScreenAwakeStatus =
  /** Asking the browser. */
  | "pending"
  /** The screen is being kept awake. */
  | "active"
  /** Not held: the page is hidden, or the lock was let go. */
  | "off"
  /** The browser can't or won't (no support, low battery, ...). */
  | "unavailable"
  /** Not needed: the iOS app goes on recording while the phone is locked. */
  | "unneeded";

/**
 * Holds a screen wake lock until the returned function is called, taking it
 * again whenever the page becomes visible. Never throws: recording carries on
 * without the lock, and `onChange` reports where things stand.
 */
export function keepScreenAwake(onChange: (status: ScreenAwakeStatus) => void): () => void {
  // Missing in older browsers and insecure contexts, though TypeScript says otherwise.
  const wakeLock = (navigator as { wakeLock?: WakeLock }).wakeLock;
  if (!wakeLock) {
    onChange("unavailable");
    return () => {};
  }

  let lock: WakeLockSentinel | null = null;
  let requesting = false;
  let shownDuringRequest = false;
  let stopped = false;

  const visible = () => document.visibilityState === "visible";
  // A hidden page losing the lock is expected; a visible one means the browser refused.
  const reportNotHeld = () => onChange(visible() ? "unavailable" : "off");

  async function acquire() {
    if (stopped || lock) return;
    if (requesting) {
      shownDuringRequest = true;
      return;
    }
    if (!visible()) return onChange("off");

    requesting = true;
    onChange("pending");
    try {
      const granted = await wakeLock!.request("screen");
      if (stopped) {
        await granted.release();
      } else if (granted.released) {
        reportNotHeld();
      } else {
        lock = granted;
        granted.addEventListener("release", () => {
          if (lock !== granted) return;
          lock = null;
          reportNotHeld();
        });
        onChange("active");
      }
    } catch (error) {
      console.warn("Couldn't keep the screen awake.", error);
      if (!stopped) reportNotHeld();
    } finally {
      requesting = false;
      // The page was hidden and shown again while asking, so that answer may be stale.
      if (shownDuringRequest) {
        shownDuringRequest = false;
        void acquire();
      }
    }
  }

  const onVisibilityChange = () => {
    if (visible()) void acquire();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  void acquire();

  return () => {
    if (stopped) return;
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    const held = lock;
    lock = null;
    held?.release().catch((error: unknown) => console.warn("Couldn't release the screen wake lock.", error));
    onChange("off");
  };
}
