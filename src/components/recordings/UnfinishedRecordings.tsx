import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { UnfinishedRecording } from "@/lib/recording/recovery";
import { formatRecordingDate } from "@/lib/dashboard";

const BUSY_TEXT = {
  tab: "Open in another tab.",
  elsewhere: "May still be recording on another device. You can take over once it has been inactive for a few minutes.",
};

interface UnfinishedRecordingsProps {
  recordings: UnfinishedRecording[];
  pendingId: string | null;
  /** What is being done to the pending recording: only that button shows it. */
  pendingAction: "resume" | "finish" | null;
  error: string | null;
  /** Holds back the buttons while the page is still loading. */
  disabled?: boolean;
  onResume: (id: string) => void;
  onFinish: (id: string) => void;
}

/** Offers to resume or finish recordings that weren't saved. Renders nothing when there are none. */
export function UnfinishedRecordings({ recordings, pendingId, pendingAction, error, disabled, onResume, onFinish }: UnfinishedRecordingsProps) {
  if (recordings.length === 0 && !error) return null;

  return (
    <Alert className="mb-6">
      <AlertTitle>Unfinished recordings</AlertTitle>
      <AlertDescription>
        {error && (
          <p role="alert" className="text-destructive mb-2">
            {error}
          </p>
        )}
        <ul aria-label="Unfinished recordings" className="divide-y divide-border">
          {recordings.map(({ id, title, createdAt, busy }) => {
            // Only rendered after a check in the browser, so the local date is safe to use.
            const { date, time } = formatRecordingDate(createdAt, true);
            return (
              <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{title}</div>
                  <div className="text-xs text-muted-foreground">{busy ? BUSY_TEXT[busy] : `Not saved. Started ${date}, ${time}.`}</div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disabled || !!busy || pendingId !== null}
                    busy={pendingId === id && pendingAction === "resume"}
                    busyLabel="Resuming…"
                    onClick={() => onResume(id)}
                  >
                    Resume
                  </Button>
                  <Button
                    size="sm"
                    disabled={disabled || !!busy || pendingId !== null}
                    busy={pendingId === id && pendingAction === "finish"}
                    busyLabel="Saving…"
                    onClick={() => onFinish(id)}
                  >
                    Finish & save
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
