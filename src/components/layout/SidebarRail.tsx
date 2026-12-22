import type { ReactNode } from "react";
import type { Route } from "next";
import { CalendarCheck, Folder, Home, Menu, MessageSquare, Trash2, type LucideIcon } from "lucide-react";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import type { SidebarView } from "@/components/layout/Sidebar";
import { SidebarToggle } from "@/components/layout/SidebarToggle";
import { Button } from "@/components/ui/button";
import { NEW_CHAT_HREF, PLANNER_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface SidebarRailProps {
  activeView: SidebarView;
  /** The account menu, at the foot. */
  account: ReactNode;
  /** A mouse came over the button that opens the sidebar. */
  onPeek: () => void;
  onExpand: () => void;
  onOpenRecordings: () => void;
  /** Only the top button, while the sidebar floats over the rest. */
  bare: boolean;
  className?: string;
}

/**
 * Marks an icon: "page" when it leads to the page that is open, true when that
 * page is one of its own, like a saved chat under Chat.
 */
type Current = "page" | true | undefined;

const variantFor = (current: Current) => (current ? "sidebarActive" : "sidebar");

function RailLink({ href, label, icon: Icon, current }: { href: Route; label: string; icon: LucideIcon; current: Current }) {
  return (
    <Button asChild size="icon" variant={variantFor(current)} className={cn("shrink-0 justify-center", pendingPulse)}>
      <AppLink href={href} aria-label={label} title={label} aria-current={current}>
        <Icon aria-hidden />
      </AppLink>
    </Button>
  );
}

/** The collapsed sidebar: a strip of icons, so that every page stays one click away. */
export function SidebarRail({ activeView, account, onPeek, onExpand, onOpenRecordings, bare, className }: SidebarRailProps) {
  const pageOf = (view: SidebarView) => (activeView === view ? "page" : undefined);
  const inRecordings = activeView === "folder" || activeView === "recording" || undefined;

  // Both gone at once, since the floating sidebar is the same colour and would seem doubled; back gently as it leaves.
  const surface = bare ? "invisible opacity-0" : "transition-[opacity,visibility] duration-200 motion-reduce:transition-none";

  return (
    <aside
      className={cn(
        "flex w-14 flex-col items-center border-r",
        bare ? "border-transparent" : "border-sidebar-border bg-sidebar transition-colors duration-200 motion-reduce:transition-none",
        className,
      )}
    >
      {/* As tall as the open sidebar's header, so the button stays level with the one there. */}
      <div className="flex h-16 shrink-0 items-center">
        <SidebarToggle
          data-sidebar-expand
          label="Lock sidebar open"
          icon={Menu}
          tooltip="beside"
          onClick={onExpand}
          // A finger or pen has no hover: its tap only locks the sidebar open.
          onPointerEnter={(event) => event.pointerType === "mouse" && onPeek()}
        />
      </div>

      <nav className={cn("flex min-h-0 flex-1 flex-col items-center gap-1 self-stretch overflow-y-auto py-1", surface)}>
        <RailLink href="/" label="Home" icon={Home} current={pageOf("dashboard")} />
        <RailLink href={PLANNER_HREF} label="Planner" icon={CalendarCheck} current={pageOf("planner")} />
        <RailLink href={NEW_CHAT_HREF} label="Chat" icon={MessageSquare} current={activeView === "savedChat" || pageOf("chat")} />
        <Button
          size="icon"
          variant={variantFor(inRecordings)}
          className="shrink-0 justify-center"
          aria-label="Recordings"
          aria-current={inRecordings}
          title="Recordings"
          onClick={onOpenRecordings}
        >
          <Folder aria-hidden />
        </Button>
      </nav>

      <div className={cn("flex flex-col items-center gap-1 self-stretch border-t border-sidebar-border py-2", surface)}>
        <RailLink href="/trash" label="Trash" icon={Trash2} current={pageOf("trash")} />
        {account}
      </div>
    </aside>
  );
}
