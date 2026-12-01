import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface StopRecordingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
  isStopping: boolean;
}

export function StopRecordingDialog({ open, onOpenChange, onCancel, onConfirm, isStopping }: StopRecordingDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Stop recording?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Once you stop this recording, you will not be able to resume it. Are you sure you want to stop and save?
        </p>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onCancel} disabled={isStopping}>
            Continue recording
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={isStopping}>
            Stop & Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
