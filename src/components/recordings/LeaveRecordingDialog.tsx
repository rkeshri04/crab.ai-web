import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface LeaveRecordingDialogProps {
  open: boolean;
  /** Text isn't being kept on this device. */
  noLocalCopy: boolean;
  onStay: () => void;
  onLeave: () => void;
}

export function LeaveRecordingDialog({ open, noLocalCopy, onStay, onLeave }: LeaveRecordingDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onStay()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave this recording?</DialogTitle>
          <DialogDescription>
            Recording will stop without being saved. You can resume or finish it later from the dashboard.
            {noLocalCopy && " This device isn't keeping a copy, so text that hasn't been uploaded could be lost."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onStay}>
            Stay
          </Button>
          <Button variant="destructive" onClick={onLeave}>
            Leave
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
