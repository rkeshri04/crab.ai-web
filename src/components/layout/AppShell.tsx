"use client";

import { useEffect, useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { AppLayout } from "@/components/layout/AppLayout";
import type { SidebarView } from "@/components/layout/Sidebar";
import { useUserData } from "@/context/UserDataContext";

function hrefFor(view: SidebarView, recordingId?: string): Route {
  if (view === "recording" && recordingId) return `/r/${encodeURIComponent(recordingId)}` as Route;
  if (view === "settings") return "/settings";
  return "/";
}

function viewFor(pathname: string): { view: SidebarView; recordingId?: string } {
  const match = /^\/r\/([^/]+)\/?$/.exec(pathname);
  if (match) return { view: "recording", recordingId: decodeURIComponent(match[1]) };
  if (pathname === "/settings") return { view: "settings" };
  return { view: "dashboard" };
}

/**
 * The sidebar shell. It lives in the (app) layout, so it stays mounted across
 * /, /r/[id] and /settings, and the sidebar's expand/collapse state survives
 * navigation. The live session (/recording) is full screen, without it.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { recordings } = useUserData();

  // The clicked item highlights immediately, while the server renders the new page.
  const [activePath, setActivePath] = useOptimistic(pathname);
  const [, startTransition] = useTransition();

  // The sidebar uses buttons, which Next.js doesn't prefetch the way it does
  // links, so warm the two fixed pages.
  useEffect(() => {
    router.prefetch("/");
    router.prefetch("/settings");
  }, [router]);

  const sidebarRecordings = useMemo(() => recordings.map((r) => ({ id: r.id, title: r.title })), [recordings]);

  if (pathname === "/recording") return children;

  const { view, recordingId } = viewFor(activePath);

  const navigate = (next: SidebarView, id?: string) => {
    const href = hrefFor(next, id);
    startTransition(() => {
      setActivePath(href);
      router.push(href);
    });
  };

  return (
    <AppLayout recordings={sidebarRecordings} activeView={view} activeRecordingId={recordingId} onNavigate={navigate}>
      {children}
    </AppLayout>
  );
}
