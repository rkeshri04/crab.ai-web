"use client";

import { NativeBackButton } from "@nextshell/web";
import { ChevronLeft } from "lucide-react";

/** Back to the screen before, in the iOS app only: it has no header, and not everyone finds the swipe. */
export function NativeBack() {
  return (
    <NativeBackButton aria-label="Back" className="-ml-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted">
      <ChevronLeft aria-hidden className="h-6 w-6" />
    </NativeBackButton>
  );
}
