"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { applyTheme, followTheme, forgetTheme } from "@/lib/theme-preference";

/** Mounted once, so every page follows the mode and theme, not only the one that sets them. */
export function ThemeSync({ signedIn }: { signedIn: boolean }) {
  const wasSignedIn = useRef(signedIn);

  useEffect(followTheme, []);

  // Signing in or out swaps the page without loading it, so the script in <head> doesn't run again.
  // Before the paint, so the new page never shows in the old one's colours.
  useLayoutEffect(() => {
    if (wasSignedIn.current && !signedIn) forgetTheme();
    else applyTheme();
    wasSignedIn.current = signedIn;
  }, [signedIn]);

  return null;
}
