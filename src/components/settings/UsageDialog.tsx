import { ChartNoAxesColumn } from "lucide-react";
import { PlanUsageCard } from "@/components/settings/PlanUsageCard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePlanUsage } from "@/hooks/use-plan-usage";

interface UsageDialogProps {
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

/** The plan and its usage, opened from the account menu. */
export function UsageDialog({ open, onClose, onCloseAutoFocus }: UsageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="md:max-h-[90dvh] md:max-w-2xl md:overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <ChartNoAxesColumn aria-hidden className="w-5 h-5 text-primary" />
            </div>
            <DialogTitle className="text-xl">Usage</DialogTitle>
          </div>
          <DialogDescription>Your plan, and how much of it you have used.</DialogDescription>
        </DialogHeader>
        <UsageBody />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is, so every opening reads the counts again. */
function UsageBody() {
  const { data, error } = usePlanUsage();
  if (data) return <PlanUsageCard usage={data} />;
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Something went wrong</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  return (
    <p role="status" className="text-muted-foreground">
      Loading your usage…
    </p>
  );
}
