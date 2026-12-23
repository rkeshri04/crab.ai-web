"use client";

import { useRouter } from "@nextshell/web";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** Back to the screen before, in the iOS app only: it has no header, and not everyone finds the swipe. */
export function NativeBack({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={() => router.back()}
      className={cn("-ml-3 hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted native:inline-flex", className)}
    >
      <ChevronLeft aria-hidden className="h-6 w-6" />
    </button>
  );
}
