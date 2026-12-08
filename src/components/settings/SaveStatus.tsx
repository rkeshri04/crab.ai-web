import { cn } from "@/lib/utils";

/** How saving a setting is going. */
export type SaveState = { status: "idle" | "saving" | "saved" } | { status: "failed"; error: string };

const PROGRESS = { idle: "", saving: "Saving…", saved: "Saved", failed: "" };

/** The line under a setting that says so, or why not. */
export function SaveStatus({ save }: { save: SaveState }) {
  return <StatusLines progress={PROGRESS[save.status]} error={save.status === "failed" ? save.error : ""} />;
}

/** What a row of settings has to say: how it is going, or why it failed. Empty strings say nothing. */
export function StatusLines({ progress, error }: { progress: string; error: string }) {
  return (
    <>
      {/* Both are in the page from the start, or screen readers can miss what appears in them. */}
      <p role="status" className={cn("text-sm text-muted-foreground sm:text-right", progress && "mt-2")}>
        {progress}
      </p>
      <p role="alert" className={cn("text-sm text-destructive sm:text-right", error && "mt-2")}>
        {error}
      </p>
    </>
  );
}
