import { createContext, useContext } from "react";
import type { Route } from "next";

export interface NavigationContextValue {
  /** Goes to another page of the app, showing that it is on the way. `replace` leaves no history entry behind. */
  navigate: (href: Route, options?: { replace?: boolean }) => void;
  /** Where the app is going; null once that page, or its loading screen, is shown. */
  pendingHref: Route | null;
}

export const NavigationContext = createContext<NavigationContextValue | null>(null);

export function useNavigation() {
  const context = useContext(NavigationContext);
  if (!context) throw new Error("useNavigation must be used within a NavigationProvider");
  return context;
}
