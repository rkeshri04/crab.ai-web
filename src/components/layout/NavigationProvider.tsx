"use client";

import { useCallback, useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useRouter as useNativeRouter } from "@nextshell/web";
import { NavigationProgress } from "@/components/layout/NavigationProgress";
import { NavigationContext, type NavigationContextValue } from "@/context/NavigationContext";

/**
 * Every move between the app's pages goes through here, so that each one shows
 * at once that it has started.
 */
export function NavigationProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const nativeRouter = useNativeRouter();
  // Optimistic state lasts as long as the transition: until the new page, or its loading screen, is on screen.
  const [pendingHref, setPendingHref] = useOptimistic<Route | null>(null);
  const [, startTransition] = useTransition();

  const navigate = useCallback<NavigationContextValue["navigate"]>(
    (href, options) => {
      startTransition(() => {
        setPendingHref(href);
        if (options?.replace) router.replace(href);
        else if (options?.samePage) router.push(href);
        else nativeRouter.push(href);
      });
    },
    [router, nativeRouter, setPendingHref],
  );

  const value = useMemo(() => ({ navigate, pendingHref }), [navigate, pendingHref]);

  return (
    <NavigationContext.Provider value={value}>
      {pendingHref !== null && <NavigationProgress />}
      {children}
    </NavigationContext.Provider>
  );
}
