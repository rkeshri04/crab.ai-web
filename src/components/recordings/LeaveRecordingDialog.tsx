import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface LeaveRecordingDialogProps {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}

export function LeaveRecordingDialog({ open, onStay, onLeave }: LeaveRecordingDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onStay()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave this recording?</DialogTitle>
          <DialogDescription>
            Recording will stop and you won&apos;t be able to resume it. To finish it properly, stay and use Stop &amp; Save.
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
