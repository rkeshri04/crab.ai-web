import { cn } from "@/lib/utils";

/** How a row of the sidebar's lists looks: folders, recordings and chats. */

export const rowClass = (active: boolean) =>
  cn(
    "group flex items-center rounded-md text-sm",
    active
      ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
  );

export const rowButtonClass = "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * With a mouse, a row's dots show while it is hovered, has keyboard focus or has
 * its menu open. Touch screens have no hover, so there they always show.
 */
export const rowMenuClass =
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100";

/**
 * The Chat and Recordings sections: the heading stays and the list scrolls under
 * it. Under 40rem tall there is no room for that, so the sidebar scrolls whole.
 */
export const sectionClass = "flex min-h-0 flex-col pt-4";
export const sectionListClass = "min-h-0 overflow-y-auto";
