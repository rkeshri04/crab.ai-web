import { useEffect, useState } from "react";

/** A page that is ready this soon shouldn't flash the bar. */
const SHOW_AFTER_MS = 100;

/**
 * The thin bar across the top of the screen while a page is on its way. Mounted
 * only for that long. How long the wait will be is unknown, so it slows down as
 * it goes and never arrives; with reduced motion it just stands there.
 */
export function NavigationProgress() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  return (
    // Above dialogs and the phone menu, which a navigation may start from.
    <div role="progressbar" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div className="h-full origin-left bg-primary motion-safe:animate-navigation-progress" />
    </div>
  );
}
