import { cn } from "@/lib/utils";

/** How saving a setting is going. */
export type SaveState = { status: "idle" | "saving" | "saved" } | { status: "failed"; error: string };

const PROGRESS = { idle: "", saving: "Saving…", saved: "Saved", failed: "" };

/** The line under a setting that says so, or why not. */
export function SaveStatus({ save }: { save: SaveState }) {
  const failed = save.status === "failed";
  return (
    <>
      {/* Both are in the page from the start, or screen readers can miss what appears in them. */}
      <p role="status" className={cn("text-sm text-muted-foreground sm:text-right", PROGRESS[save.status] && "mt-2")}>
        {PROGRESS[save.status]}
      </p>
      <p role="alert" className={cn("text-sm text-destructive sm:text-right", failed && "mt-2")}>
        {failed && save.error}
      </p>
    </>
  );
}
