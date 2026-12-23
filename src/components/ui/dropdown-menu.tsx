"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { ChevronRight } from "lucide-react";

import { Spinner, SPINNER_FOR_ICON } from "@/components/ui/button";
import { useRunning } from "@/components/ui/use-running";
import { cn } from "@/lib/utils";

const contentClass =
  "z-50 min-w-[10rem] overflow-hidden rounded-md border dark:border-input bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

const itemClass =
  "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 max-md:py-2.5 [&_svg]:size-4 [&_svg]:shrink-0";

const CloseMenuContext = React.createContext<() => void>(() => {});

/** It holds its own open state, so that an item can close it once its action is done. */
function DropdownMenu(props: Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Root>, "open" | "defaultOpen" | "onOpenChange">) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <CloseMenuContext.Provider value={close}>
      <DropdownMenuPrimitive.Root {...props} open={open} onOpenChange={setOpen} />
    </CloseMenuContext.Provider>
  );
}

const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(({ className, sideOffset = 4, collisionPadding = 8, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        contentClass,
        className,
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuContent.displayName = DropdownMenuPrimitive.Content.displayName;

interface DropdownMenuItemProps extends React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> {
  destructive?: boolean;
  /** What the item says while the promise its `onSelect` returned runs, e.g. "Signing out…". */
  busyLabel?: string;
}

/** When `onSelect` returns a promise, the menu stays open with a spinner in the item until it is done. */
const DropdownMenuItem = React.forwardRef<React.ElementRef<typeof DropdownMenuPrimitive.Item>, DropdownMenuItemProps>(
  ({ className, destructive, busyLabel, onSelect, disabled, children, ...props }, ref) => {
    const closeMenu = React.useContext(CloseMenuContext);
    const { running, track } = useRunning();
    return (
      <DropdownMenuPrimitive.Item
        ref={ref}
        className={cn(
          itemClass,
          destructive ? "text-destructive focus:bg-destructive focus:text-destructive-foreground" : "focus:bg-accent focus:text-accent-foreground",
          running && ["data-[disabled]:opacity-80", SPINNER_FOR_ICON],
          className,
        )}
        {...props}
        disabled={disabled || running}
        aria-busy={running || undefined}
        onSelect={(event) => {
          const done = track(onSelect?.(event));
          if (!done) return;
          event.preventDefault();
          void done.then(closeMenu);
        }}
      >
        {/* Not beside the children otherwise: with asChild there may be only one. */}
        {running ? (
          <>
            <Spinner />
            {busyLabel ?? children}
          </>
        ) : (
          children
        )}
      </DropdownMenuPrimitive.Item>
    );
  },
);
DropdownMenuItem.displayName = DropdownMenuPrimitive.Item.displayName;

const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const DropdownMenuSubTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubTrigger ref={ref} className={cn(itemClass, "focus:bg-accent data-[state=open]:bg-accent", className)} {...props}>
    {children}
    <ChevronRight aria-hidden className="ml-auto" />
  </DropdownMenuPrimitive.SubTrigger>
));
DropdownMenuSubTrigger.displayName = DropdownMenuPrimitive.SubTrigger.displayName;

const DropdownMenuSubContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent>
>(({ className, collisionPadding = 8, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.SubContent ref={ref} collisionPadding={collisionPadding} className={cn(contentClass, className)} {...props} />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuSubContent.displayName = DropdownMenuPrimitive.SubContent.displayName;

const DropdownMenuSeparator = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => <DropdownMenuPrimitive.Separator ref={ref} className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />);
DropdownMenuSeparator.displayName = DropdownMenuPrimitive.Separator.displayName;

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuSeparator,
};
