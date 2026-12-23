import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLanguageLabel } from "@/lib/utils";

interface AppSpeechDialogProps {
  /** The language to download; null when nothing is being asked. */
  language: string | null;
  /** From 0 to 1 while downloading. */
  progress: number | null;
  failed: boolean;
  onDownload: () => void;
  /** Also what closing the dialog does. */
  onDecline: () => void;
}

/** Offers a language the iPhone needs to keep transcribing while it is locked. */
export function AppSpeechDialog({ language, progress, failed, onDownload, onDecline }: AppSpeechDialogProps) {
  const label = getLanguageLabel(language ?? "");
  return (
    <Dialog open={language !== null} onOpenChange={(open) => !open && onDecline()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download {label}?</DialogTitle>
          <DialogDescription>
            With it, recording carries on while your iPhone is locked or you use other apps. Without it, recording stops
            whenever Crab.ai isn&apos;t on the screen.
          </DialogDescription>
        </DialogHeader>
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {failed
            ? "The download failed. Check your connection and try again."
            : progress !== null && `Downloading: ${Math.round(progress * 100)}%. Your recording starts when it's done.`}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onDecline}>
            Record without it
          </Button>
          <Button onClick={onDownload} disabled={progress !== null}>
            {failed ? "Try again" : "Download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
