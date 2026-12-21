import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  // A tint of the text colour: `muted` all but disappears on the page background.
  // Only a shape: screen readers are told once, by the loading screen itself (see LoadingStatus).
  return <div aria-hidden className={cn("rounded-md bg-foreground/10 motion-safe:animate-pulse", className)} {...props} />;
}

export { Skeleton };
