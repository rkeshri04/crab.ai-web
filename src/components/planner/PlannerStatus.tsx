import { Button } from "@/components/ui/button";

interface PlannerStatusProps {
  toReview: number;
  /** Lectures not checked yet. */
  unchecked: number;
  /** Lectures being checked elsewhere, such as right after saving. */
  checking: number;
  /** Set while "Check now" runs. */
  progress: { at: number; total: number } | null;
  onCheck: () => void;
}

const lectures = (count: number) => `${count} ${count === 1 ? "lecture" : "lectures"}`;

/** The line under the title: what waits for review, and what is still to be checked. */
export function PlannerStatus({ toReview, unchecked, checking, progress, onCheck }: PlannerStatusProps) {
  const parts = [
    toReview > 0 && `${toReview} to review`,
    progress
      ? `Checking lecture ${progress.at} of ${progress.total}…`
      : checking > 0 && `Checking ${lectures(checking)}…`,
    !progress && unchecked > 0 && `${lectures(unchecked)} not checked yet`,
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
      {/* Always there, so that screen readers announce what appears in it. */}
      <p role="status">{parts.join(" · ")}</p>
      {!progress && unchecked > 0 && (
        <Button variant="outline" size="sm" onClick={onCheck}>
          Check now
        </Button>
      )}
    </div>
  );
}
