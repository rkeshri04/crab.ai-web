import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { NativeBackdrop, NativeSheetHandle } from "@nextshell/web";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      // Lighter in dark: over a page dimmed to almost black, even a dark dialog seems to glow.
      "fixed inset-0 z-50 bg-black/80 dark:bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 max-md:[animation-duration:300ms]",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/** Darkens the iOS app's own bars as `DialogOverlay` does the page. Only rendered while open, so never on the server. */
const NativeOverlay = () => <NativeBackdrop opacity={document.documentElement.classList.contains("dark") ? 0.6 : 0.8} />;

/**
 * Below `md`, where the layout is a phone's: a sheet that slides up from the bottom edge. The variables are
 * the iOS app's, whose keyboard would cover the sheet.
 */
const SHEET = [
  "max-md:inset-x-0 max-md:bottom-[var(--nextshell-keyboard,0px)] max-md:max-h-[calc(var(--nextshell-height,100dvh)*0.9)] max-md:overflow-y-auto max-md:overflow-x-hidden max-md:transition-[bottom,max-height] max-md:will-change-transform max-md:overscroll-contain max-md:rounded-t-2xl max-md:border-t",
  "max-md:data-[state=closed]:slide-out-to-bottom max-md:data-[state=open]:slide-in-from-bottom",
  // The speed and curve of iOS's own sheets.
  "max-md:[animation-duration:450ms] max-md:data-[state=closed]:[animation-duration:300ms] max-md:[animation-timing-function:cubic-bezier(0.32,0.72,0,1)]",
];

/** From `md` up: a box in the middle of the screen. */
const CENTERED = [
  "md:left-[50%] md:top-[50%] md:w-full md:max-w-lg md:translate-x-[-50%] md:translate-y-[-50%] md:rounded-lg md:border",
  "md:data-[state=closed]:fade-out-0 md:data-[state=open]:fade-in-0 md:data-[state=closed]:zoom-out-95 md:data-[state=open]:zoom-in-95",
  "md:data-[state=closed]:slide-out-to-left-1/2 md:data-[state=closed]:slide-out-to-top-[48%] md:data-[state=open]:slide-in-from-left-1/2 md:data-[state=open]:slide-in-from-top-[48%]",
];

/** In the iOS app, focusing the first field would bring up the keyboard while the sheet is still on its way. */
function focusSheet(event: Event) {
  if (!document.documentElement.hasAttribute("data-native")) return;
  event.preventDefault();
  (event.target as HTMLElement).focus({ preventScroll: true });
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => {
  const closeButton = React.useRef<HTMLButtonElement>(null);
  return (
    <DialogPortal>
      <NativeOverlay />
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        onOpenAutoFocus={focusSheet}
        className={cn(
          "fixed z-50 grid grid-cols-[minmax(0,1fr)] gap-4 bg-background dark:border-input dark:bg-popover p-6 shadow-lg outline-none duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out",
          SHEET,
          CENTERED,
          className,
        )}
        {...props}
      >
        <NativeSheetHandle className="md:hidden" onClose={() => closeButton.current?.click()} />
        {children}
        <DialogPrimitive.Close ref={closeButton} className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity data-[state=open]:bg-accent data-[state=open]:text-muted-foreground hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
