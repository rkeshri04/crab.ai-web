import { useEffect, useRef, useState } from "react";

/** A menu or dialog, which may have been opened from the sidebar and reach past it. */
const POPUP = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/**
 * The collapsed sidebar brought out over the page for a while. It goes when the
 * pointer moves off it or leaves the window, and on Escape.
 */
export function useSidebarPeek(collapsed: boolean) {
  // "leaving" keeps the sidebar's peeking look while it slides away.
  const [peek, setPeek] = useState<"shown" | "leaving" | null>(null);
  const ref = useRef<HTMLElement>(null);

  // Locked open, there is nothing left to bring out. Adjusted while rendering, so it never shows the peeking look.
  if (!collapsed && peek) setPeek(null);

  useEffect(() => {
    if (peek !== "shown") return;
    const leave = () => !document.querySelector(POPUP) && setPeek("leaving");
    // The width without the slide: the sidebar's edge is where it is going to be.
    const onPointerMove = (event: PointerEvent) => ref.current && event.clientX > ref.current.offsetLeft + ref.current.offsetWidth && leave();
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && leave();
    document.addEventListener("pointermove", onPointerMove);
    document.documentElement.addEventListener("mouseleave", leave);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("mouseleave", leave);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [peek]);

  return { peek, ref, show: () => setPeek("shown") };
}
