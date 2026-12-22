import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface SidebarToggleProps extends ComponentProps<"button"> {
  /** What a click does: the button's name and its tooltip. */
  label: string;
  icon: LucideIcon;
  /** Where the tooltip goes. Beside the button leaves the room under it free. */
  tooltip: "below" | "beside";
}

/**
 * The button that closes the sidebar or locks it open. It is not a `Button`:
 * that one transitions all it inherits, visibility too, and so can't take the
 * focus at the moment its sidebar is shown.
 */
export function SidebarToggle({ label, icon: Icon, tooltip, className, ...props }: SidebarToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts="Meta+B Control+B"
      className={cn(
        "group/toggle relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <Icon aria-hidden className="h-5 w-5" />
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute z-50 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-sm font-normal text-popover-foreground opacity-0 shadow-md group-hover/toggle:opacity-100 group-focus-visible/toggle:opacity-100",
          tooltip === "below" ? "right-0 top-full mt-1" : "left-full ml-2",
        )}
      >
        {label}
      </span>
    </button>
  );
}
