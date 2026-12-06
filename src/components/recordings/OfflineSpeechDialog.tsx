import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLanguageLabel } from "@/lib/utils";

interface OfflineSpeechDialogProps {
  /** The language whose pack is offered; null when nothing is being asked. */
  language: string | null;
  onDownload: () => void;
  /** Also what closing the dialog does. */
  onDecline: () => void;
}

/** Offers the browser's on-device language pack before a recording starts. */
export function OfflineSpeechDialog({ language, onDownload, onDecline }: OfflineSpeechDialogProps) {
  return (
    <Dialog open={language !== null} onOpenChange={(open) => !open && onDecline()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keep transcribing without internet?</DialogTitle>
          <DialogDescription>
            Your browser can download a speech pack for {getLanguageLabel(language ?? "")}. If it can&apos;t reach its speech
            service during a lecture, it then transcribes on this device, though maybe less accurately. Your recording starts
            either way.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onDecline}>
            No thanks
          </Button>
          <Button onClick={onDownload}>Download</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
