import { useId, type ReactNode } from "react";
import { Coffee, Lock, TriangleAlert, WifiOff } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describeGap, gapsTitle, type RecordingGap } from "@/lib/recording/gap";
import type { ScreenAwakeStatus } from "@/lib/recording/screenWakeLock";

const KEEP_OPEN = "Keep this tab visible and the lid open.";

const SCREEN_TEXT: Record<ScreenAwakeStatus, string> = {
  pending: KEEP_OPEN,
  active: `Keeping the screen awake. ${KEEP_OPEN}`,
  off: KEEP_OPEN,
  unavailable: `Couldn't keep the screen awake: stop your computer from sleeping yourself. ${KEEP_OPEN}`,
  unneeded: "You can lock your iPhone or use other apps. Recording carries on.",
};

interface RecordingStatusProps {
  /** Null once the recording has stopped, when sleep no longer matters. */
  screen: ScreenAwakeStatus | null;
  /** The browser is transcribing on this device, as its speech server isn't responding. */
  onDevice: boolean;
  gaps: RecordingGap[];
  onDismissGaps: () => void;
  /** Alerts shown above the gaps. */
  children?: ReactNode;
}

/** Whether the computer is being kept awake, which engine is transcribing, problems, and anything missed while it was recording. */
export function RecordingStatus({ screen, onDevice, gaps, onDismissGaps, children }: RecordingStatusProps) {
  const Icon = screen === "unavailable" ? TriangleAlert : screen === "unneeded" ? Lock : Coffee;

  return (
    <div className="px-4 pt-4 md:px-8">
      <div className="max-w-4xl mx-auto space-y-3">
        {screen && (
          <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Icon className="w-4 h-4 shrink-0" aria-hidden />
            {SCREEN_TEXT[screen]}
          </p>
        )}
        {/* Always there: screen readers announce changes to a live region, not its arrival. */}
        <div role="status" className="text-sm text-muted-foreground empty:!m-0">
          {onDevice && (
            <p className="flex items-center justify-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" aria-hidden />
              The speech service isn&apos;t responding, so this device is transcribing. It may be less accurate.
            </p>
          )}
        </div>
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
        <AlertTitle id={titleId}>{gapsTitle(gaps)}</AlertTitle>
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
