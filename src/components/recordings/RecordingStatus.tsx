import { useId, type ReactNode } from "react";
import { Coffee, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describeGap, type RecordingGap } from "@/lib/recording/gap";
import type { ScreenAwakeStatus } from "@/lib/recording/screenWakeLock";

const KEEP_OPEN = "Keep this tab visible and the lid open.";

const SCREEN_TEXT: Record<ScreenAwakeStatus, string> = {
  pending: KEEP_OPEN,
  active: `Keeping the screen awake. ${KEEP_OPEN}`,
  off: KEEP_OPEN,
  unavailable: `Couldn't keep the screen awake: stop your computer from sleeping yourself. ${KEEP_OPEN}`,
};

interface RecordingStatusProps {
  /** Null once the recording has stopped, when sleep no longer matters. */
  screen: ScreenAwakeStatus | null;
  gaps: RecordingGap[];
  onDismissGaps: () => void;
  /** Alerts shown above the gaps. */
  children?: ReactNode;
}

/** Whether the computer is being kept awake, problems, and anything missed while it was recording. */
export function RecordingStatus({ screen, gaps, onDismissGaps, children }: RecordingStatusProps) {
  const Icon = screen === "unavailable" ? TriangleAlert : Coffee;

  return (
    <div className="px-4 pt-4 md:px-8">
      <div className="max-w-4xl mx-auto space-y-3">
        {screen && (
          <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Icon className="w-4 h-4 shrink-0" aria-hidden />
            {SCREEN_TEXT[screen]}
          </p>
        )}
        {children}
        {gaps.length > 0 && <MissingParts gaps={gaps} onDismiss={onDismissGaps} />}
      </div>
    </div>
  );
}

/**
 * What the transcript lacks. Only the heading is announced, once: a recognizer
 * that keeps hanging adds a line each time, which would otherwise be read again
 * and again over the lecture.
 */
function MissingParts({ gaps, onDismiss }: { gaps: RecordingGap[]; onDismiss: () => void }) {
  const titleId = useId();

  return (
    <Alert role="group" aria-labelledby={titleId} variant="destructive" className="bg-card">
      <div role="alert">
        <AlertTitle id={titleId}>Part of this recording is missing</AlertTitle>
        <AlertDescription>Recording has carried on.</AlertDescription>
      </div>
      <AlertDescription className="flex flex-wrap items-end justify-between gap-3">
        {/* Scrolls, so a long list can't push the transcript off a small screen. */}
        <ul aria-label="Missing parts" tabIndex={0} className="max-h-24 min-w-0 flex-1 basis-60 overflow-y-auto">
          {gaps.map((gap, index) => (
            <li key={index}>{describeGap(gap)}</li>
          ))}
        </ul>
        <Button variant="outline" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </AlertDescription>
    </Alert>
  );
}
