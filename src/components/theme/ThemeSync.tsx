"use client";

import { useEffect } from "react";
import { followTheme } from "@/lib/theme-preference";

/** Mounted once, so every page follows the theme, not only the one that sets it. */
export function ThemeSync() {
  useEffect(followTheme, []);
  return null;
}
