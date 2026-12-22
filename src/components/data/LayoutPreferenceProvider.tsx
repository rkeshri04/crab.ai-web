"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { LayoutPreferenceContext } from "@/context/LayoutPreferenceContext";
import { layoutCookie, type LayoutPreference } from "@/lib/layout-preference";

/**
 * Holds the layout from the cookie the server read. The app's layout isn't
 * rendered again between pages, so from then on this is what is current.
 */
export function LayoutPreferenceProvider({ initial, children }: { initial: LayoutPreference; children: ReactNode }) {
  const [layout, setLayout] = useState(initial);
  const latest = useRef(layout);

  const updateLayout = useCallback((change: Partial<LayoutPreference>) => {
    latest.current = { ...latest.current, ...change };
    setLayout(latest.current);
    // Where cookies are blocked this does nothing: the layout is only not remembered.
    document.cookie = layoutCookie(latest.current);
  }, []);

  const value = useMemo(() => ({ layout, updateLayout }), [layout, updateLayout]);
  return <LayoutPreferenceContext.Provider value={value}>{children}</LayoutPreferenceContext.Provider>;
}
