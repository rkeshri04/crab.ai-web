import { createContext, useContext } from "react";
import type { LayoutPreference } from "@/lib/layout-preference";

/** How the app is laid out in this browser. Provided by src/components/data/LayoutPreferenceProvider.tsx. */
export interface LayoutPreferenceContextValue {
  layout: LayoutPreference;
  /** Changes part of it, and remembers the whole. */
  updateLayout: (change: Partial<LayoutPreference>) => void;
}

export const LayoutPreferenceContext = createContext<LayoutPreferenceContextValue | undefined>(undefined);

export function useLayoutPreference() {
  const ctx = useContext(LayoutPreferenceContext);
  if (!ctx) throw new Error("useLayoutPreference must be used within a LayoutPreferenceProvider");
  return ctx;
}
