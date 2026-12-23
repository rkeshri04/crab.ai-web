"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { Loader2 } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";

import { useRunning } from "@/components/ui/use-running";
import { cn } from "@/lib/utils";

/** A busy control's own icon gives its place to the spinner. */
export const SPINNER_FOR_ICON = "[&>svg:not([data-spinner])]:hidden";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium ring-offset-background transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90 shadow-md hover:shadow-lg",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        sidebar: "justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        sidebarActive: "justify-start bg-sidebar-accent text-sidebar-accent-foreground font-semibold",
        recording: "bg-foreground text-background hover:bg-foreground/90 shadow-lg",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-lg px-8",
        xl: "h-12 rounded-xl px-10 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/** Still under reduced motion: a motionless ring, with the label saying what is happening. */
export function Spinner() {
  return <Loader2 data-spinner aria-hidden="true" className="animate-spin motion-reduce:animate-none" />;
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * The action this button started is running: a spinner, and no second click.
   * Only needed when that isn't `onClick`'s own promise, for which the button is busy by itself.
   */
  busy?: boolean;
  /** What the button says while busy, e.g. "Creating…". Without it the spinner joins the normal label. */
  busyLabel?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy: busyProp = false, busyLabel, onClick, children, ...props }, ref) => {
    const { running, track } = useRunning();
    if (asChild) {
      return <Slot className={cn(buttonVariants({ variant, size, className }))} ref={ref} onClick={onClick} {...props}>{children}</Slot>;
    }
    const busy = busyProp || running;
    // Busy buttons are disabled, so a second click or Enter sends nothing. They
    // stay brighter than a plain disabled one so the spinner is easy to see.
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }), busy && ["disabled:opacity-80", SPINNER_FOR_ICON])}
        ref={ref}
        {...props}
        onClick={onClick && ((event) => void track(onClick(event)))}
        disabled={props.disabled || busy}
        aria-busy={busy || undefined}
      >
        {busyLabel === undefined ? (
          <>
            {busy && <Spinner />}
            {children}
          </>
        ) : (
          // Both labels share one cell, so the button is as wide as the longer
          // one and doesn't jump. The one not shown is hidden from everything,
          // screen readers included.
          <span className="inline-grid">
            <span className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", busy && "invisible")}>{children}</span>
            <span className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", !busy && "invisible")}>
              <Spinner />
              {busyLabel}
            </span>
          </span>
        )}
      </button>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
