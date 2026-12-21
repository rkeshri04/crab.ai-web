"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChatActionsProvider } from "@/components/chat/ChatActionsProvider";
import { FolderActionsProvider } from "@/components/folder/FolderActionsProvider";
import { AppLayout } from "@/components/layout/AppLayout";
import type { SidebarView } from "@/components/layout/Sidebar";
import { UsageDialog } from "@/components/settings/UsageDialog";
import { useNavigation } from "@/context/NavigationContext";
import { chatIdFromPath, folderIdFromPath, NEW_CHAT_HREF, PLANNER_HREF, recordingIdFromPath } from "@/lib/routes";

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
  // The live session has no item, so going there leaves the highlight where it is.
  const { pendingHref } = useNavigation();
  const pendingPath = pendingHref?.split("?")[0];
  const activePath = pendingPath && pendingPath !== "/recording" ? pendingPath : pathname;

  // Held here so the dialog stays open when the phone menu it came from closes.
  const [usageOpen, setUsageOpen] = useState(false);
  const usageOpener = useRef<HTMLElement | null>(null);

  // Settings is behind a menu, so no link to it is on screen to preload it. A
  // refresh drops what was preloaded, which asks for it again here; after it has
  // merely grown old, opening the menu does, as its link appears.
  useEffect(() => {
    // The route types Next.js generates leave out the options, which the router does take.
    const { prefetch } = router as { prefetch: (href: string, options: { onInvalidate: () => void }) => void };
    let mounted = true;
    const preload = () => {
      if (mounted) prefetch("/settings", { onInvalidate: preload });
    };
    preload();
    return () => {
      mounted = false;
    };
  }, [router]);

  if (pathname === "/recording") return children;

  const { view, id: activeId } = viewFor(activePath);

  return (
    // Above the sidebar and the page, which both have menus that open their dialogs.
    <FolderActionsProvider>
      <ChatActionsProvider>
        <AppLayout
          activeView={view}
          activeId={activeId}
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
