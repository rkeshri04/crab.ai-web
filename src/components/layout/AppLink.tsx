"use client";

import { useContext, type ComponentProps } from "react";
import type { Route } from "next";
import Link from "next/link";
import { NavigationContext } from "@/context/NavigationContext";

/** The pending look of a link whose page is on the way; each adds its own colours, which show without motion too. */
export const pendingPulse = "motion-safe:data-[pending]:animate-pulse";

type AppLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: Route;
  /** Called when the link is followed in this tab, not when it is opened in another. */
  onNavigate?: () => void;
};

/**
 * A link to a page of the app. It is a real link, so Next.js preloads it and it
 * opens in a new tab as usual; a plain click goes through the shared navigation,
 * and the link carries `data-pending` until its page is there.
 */
export function AppLink({ href, replace, onNavigate, ...props }: AppLinkProps) {
  // Outside the app (no provider) it is an ordinary link.
  const navigation = useContext(NavigationContext);

  return (
    <Link
      {...props}
      href={href}
      replace={replace}
      data-pending={navigation?.pendingHref === href || undefined}
      onNavigate={(event) => {
        onNavigate?.();
        if (!navigation) return;
        event.preventDefault();
        navigation.navigate(href, { replace });
      }}
    />
  );
}
