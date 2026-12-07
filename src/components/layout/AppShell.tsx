"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { ChatActionsProvider } from "@/components/chat/ChatActionsProvider";
import { FolderActionsProvider } from "@/components/folder/FolderActionsProvider";
import { AppLayout } from "@/components/layout/AppLayout";
import type { SidebarView } from "@/components/layout/Sidebar";
import { UsageDialog } from "@/components/settings/UsageDialog";
import { chatHref, chatIdFromPath, folderHref, folderIdFromPath, NEW_CHAT_HREF, PLANNER_HREF, recordingHref, recordingIdFromPath } from "@/lib/routes";

function hrefFor(view: SidebarView, id?: string): Route {
  if (view === "planner") return PLANNER_HREF;
  if (view === "chat") return NEW_CHAT_HREF;
  if (view === "savedChat" && id) return chatHref(id);
  if (view === "folder" && id) return folderHref(id);
  if (view === "recording" && id) return recordingHref(id);
  if (view === "trash") return "/trash";
  if (view === "settings") return "/settings";
  return "/";
}

function viewFor(pathname: string): { view: SidebarView; id?: string } {
  if (pathname === PLANNER_HREF) return { view: "planner" };
  if (pathname === NEW_CHAT_HREF) return { view: "chat" };
  const chatId = chatIdFromPath(pathname);
  if (chatId) return { view: "savedChat", id: chatId };
  const folderId = folderIdFromPath(pathname);
  if (folderId) return { view: "folder", id: folderId };
  const recordingId = recordingIdFromPath(pathname);
  if (recordingId) return { view: "recording", id: recordingId };
  if (pathname === "/trash") return { view: "trash" };
  if (pathname === "/settings") return { view: "settings" };
  return { view: "dashboard" };
}

/**
 * The sidebar shell. It lives in the (app) layout, so it stays mounted across
 * /, /planner, /chat, /c/[id], /f/[id], /r/[id], /trash and /settings, and the sidebar's expand/collapse state survives
 * navigation. The live session (/recording) is full screen, without it.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  // The clicked item highlights immediately, while the server renders the new page.
  const [activePath, setActivePath] = useOptimistic(pathname);
  const [, startTransition] = useTransition();

  // Held here so the dialog stays open when the phone menu it came from closes.
  const [usageOpen, setUsageOpen] = useState(false);
  const usageOpener = useRef<HTMLElement | null>(null);

  // The sidebar uses buttons, which Next.js doesn't prefetch the way it does
  // links, so warm the fixed pages.
  useEffect(() => {
    router.prefetch("/");
    router.prefetch(PLANNER_HREF);
    router.prefetch(NEW_CHAT_HREF);
    router.prefetch("/trash");
    router.prefetch("/settings");
  }, [router]);

  if (pathname === "/recording") return children;

  const { view, id: activeId } = viewFor(activePath);

  const navigate = (next: SidebarView, id?: string) => {
    const href = hrefFor(next, id);
    startTransition(() => {
      setActivePath(href);
      router.push(href);
    });
  };

  return (
    // Above the sidebar and the page, which both have menus that open their dialogs.
    <FolderActionsProvider>
      <ChatActionsProvider>
        <AppLayout
          activeView={view}
          activeId={activeId}
          onNavigate={navigate}
          onUsage={(focusAfter) => {
            usageOpener.current = focusAfter;
            setUsageOpen(true);
          }}
        >
          {children}
        </AppLayout>
        <UsageDialog
          open={usageOpen}
          onClose={() => setUsageOpen(false)}
          onCloseAutoFocus={(event) => {
            // The button is gone if it was in the phone menu.
            if (!usageOpener.current?.isConnected) return;
            event.preventDefault();
            usageOpener.current.focus();
          }}
        />
      </ChatActionsProvider>
    </FolderActionsProvider>
  );
}
