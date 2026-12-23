import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageFrameProps {
  /** Stays in place: the title and what acts on the whole page. */
  header: ReactNode;
  /** Scrolls under the header. */
  children: ReactNode;
  /** The width of both, such as "max-w-6xl". */
  className?: string;
}

/**
 * A page of the signed-in app whose list scrolls under a header that stays put.
 * On a very short screen (a phone on its side) the header would leave the list
 * no room, so there the two scroll together, as they do in the iOS app.
 */
export function PageFrame({ header, children, className }: PageFrameProps) {
  return (
    <div className="flex flex-col [@media(min-height:32rem)]:h-full native:h-auto">
      <div className={cn("w-full mx-auto shrink-0 px-4 pt-4 md:px-8 md:pt-8", className)}>{header}</div>
      {/* `relative` keeps hidden screen reader text inside the scrolling area. */}
      <div className="relative [@media(min-height:32rem)]:min-h-0 [@media(min-height:32rem)]:flex-1 [@media(min-height:32rem)]:overflow-y-auto [scrollbar-gutter:stable_both-edges] native:overflow-visible">
        {/* The top padding leaves room for what lifts or casts a shadow on hover. */}
        <div className={cn("w-full mx-auto px-4 pt-2 pb-4 md:px-8 md:pb-8", className)}>{children}</div>
      </div>
    </div>
  );
}
