import type { ReactNode } from "react";
import { Coffee, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { RecordingGap } from "@/lib/recording/recorder";
import type { ScreenAwakeStatus } from "@/lib/recording/screenWakeLock";
import { formatTime } from "@/lib/utils";

const KEEP_OPEN = "Keep this tab visible and the lid open.";

const SCREEN_TEXT: Record<ScreenAwakeStatus, string> = {
  pending: KEEP_OPEN,
  active: `Keeping the screen awake. ${KEEP_OPEN}`,
  off: KEEP_OPEN,
  unavailable: `Couldn't keep the screen awake: stop your computer from sleeping yourself. ${KEEP_OPEN}`,
};

const formatGap = (seconds: number) => (seconds < 60 ? `${seconds} seconds` : `${Math.round(seconds / 60)} min`);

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
        {gaps.length > 0 && (
          <Alert variant="destructive" className="bg-card">
            <AlertTitle>Part of this recording is missing</AlertTitle>
            <AlertDescription className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p>The computer slept, the page was paused or speech recognition stopped responding. Recording has carried on.</p>
                <ul>
                  {gaps.map((gap, index) => (
                    <li key={index}>
                      About {formatGap(gap.durationSeconds)} at {formatTime(gap.atSeconds)}
                    </li>
                  ))}
                </ul>
              </div>
              <Button variant="outline" size="sm" onClick={onDismissGaps}>
                Dismiss
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}
