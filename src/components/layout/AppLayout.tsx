import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Menu } from "lucide-react";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { DrawerContent } from "@/components/ui/drawer";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useLayoutPreference } from "@/context/LayoutPreferenceContext";
import { SIDEBAR_LIMITS } from "@/lib/layout-preference";
import { cn } from "@/lib/utils";
import { Sidebar, type SidebarProps } from "./Sidebar";

/** Tailwind's `md` breakpoint: from here up the sidebar is always shown. */
const WIDE_SCREEN = "(min-width: 768px)";

const SIDEBAR_ID = "app-sidebar";

/** Laid out against the screen's height, with parts that scroll by themselves. In the iOS app every other page scrolls as a whole. */
const SCROLLS_INSIDE = new Set<SidebarProps["activeView"]>(["chat", "savedChat", "recording"]);

type AppLayoutProps = Omit<SidebarProps, "id" | "className" | "collapsed" | "onCollapsedChange" | "onItemAction" | "onNavigate"> & {
  children: ReactNode;
};

/**
 * The sidebar beside the page, resizable and collapsible to a strip of icons; on
 * small screens it opens from a top bar instead, and none of that applies.
 */
export function AppLayout({ children, ...sidebar }: AppLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { layout, updateLayout } = useLayoutPreference();
  const { sidebarWidth, sidebarCollapsed } = layout;
  const shell = useRef<HTMLDivElement>(null);
  const scrollsInside = SCROLLS_INSIDE.has(sidebar.activeView);
  // Set on the element while dragging, so that nothing renders again for it. The
  // mark stops the page's width from sliding after the pointer.
  const showWidth = (width: number) => {
    shell.current?.setAttribute("data-resizing", "");
    shell.current?.style.setProperty("--sidebar-width", `${width}px`);
  };
  const endResize = () => shell.current?.removeAttribute("data-resizing");

  const setCollapsed = useCallback(
    (collapsed: boolean) => {
      // Rendered at once, so that the button that undoes it is there to take the focus.
      flushSync(() => updateLayout({ sidebarCollapsed: collapsed }));
      shell.current?.querySelector<HTMLElement>(collapsed ? "[data-sidebar-expand]" : "[data-sidebar-collapse]")?.focus();
    },
    [updateLayout],
  );

  // Cmd+B or Ctrl+B switches the sidebar, where there is one and no dialog is in front of it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "b") return;
      if (!window.matchMedia(WIDE_SCREEN).matches || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      if (!event.repeat) setCollapsed(!sidebarCollapsed);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarCollapsed, setCollapsed]);

  // The menu has no place on a wide screen (a rotated tablet, a resized window).
  useEffect(() => {
    const wide = window.matchMedia(WIDE_SCREEN);
    const closeIfWide = () => wide.matches && setMenuOpen(false);
    wide.addEventListener("change", closeIfWide);
    return () => wide.removeEventListener("change", closeIfWide);
  }, []);

  return (
    // As tall as the screen, so the sidebar never moves: pages scroll inside <main>.
    <div
      ref={shell}
      data-app-shell
      data-scrolls-inside={scrollsInside || undefined}
      className={cn("group/shell flex h-dvh flex-col overflow-hidden md:flex-row", !scrollsInside && "native:h-auto native:min-h-dvh native:overflow-visible")}
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 py-2 md:hidden native:hidden">
        <Button variant="ghost" size="icon" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
          <Menu className="w-5 h-5" />
        </Button>
        <Brand />
      </header>
      <Sidebar
        {...sidebar}
        id={SIDEBAR_ID}
        collapsed={sidebarCollapsed}
        onCollapsedChange={setCollapsed}
      />
      {!sidebarCollapsed && (
        // Takes no width: the handle lies over the edge between the sidebar and the page.
        <div className="relative z-20 hidden w-0 md:block">
          <ResizeHandle
            label="Resize sidebar"
            controls={SIDEBAR_ID}
            grows="right"
            value={sidebarWidth}
            {...SIDEBAR_LIMITS}
            onResize={showWidth}
            onCommit={(width) => {
              endResize();
              updateLayout({ sidebarWidth: width });
            }}
            onCancel={() => {
              showWidth(sidebarWidth);
              endResize();
            }}
            className="absolute inset-y-0 -left-2 flex"
          />
        </div>
      )}
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DrawerContent>
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <Sidebar
            {...sidebar}
            className="h-full"
            onItemAction={() => setMenuOpen(false)}
            onNavigate={() => setMenuOpen(false)}
          />
        </DrawerContent>
      </Dialog>
      <main className={cn("relative flex-1 min-h-0 min-w-0 bg-background dotted-background overflow-auto", !scrollsInside && "native:overflow-visible")}>{children}</main>
    </div>
  );
}
