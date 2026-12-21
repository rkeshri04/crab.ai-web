import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { useSubmit } from "@/hooks/use-submit";

/** How whoever opened an action's dialog controls it. */
export interface DialogControl {
  open: boolean;
  onClose: () => void;
  /** Where the focus goes once the dialog has closed. */
  onCloseAutoFocus: (event: Event) => void;
}

interface ActionDialogProps {
  control: DialogControl;
  /** The dialog's useSubmit(). */
  form: ReturnType<typeof useSubmit>;
  title: string;
  description: ReactNode;
  submitLabel: string;
  /** What the submit button says while the change is being made, e.g. "Deleting…". */
  busyLabel: string;
  destructive?: boolean;
  /** Set while there is nothing to submit. */
  incomplete?: boolean;
  /** Does the work. Resolves with the error to show, or null, which closes the dialog. */
  onSubmit: () => Promise<string | null>;
  /** For fields that the error describes. */
  errorId?: string;
  children?: ReactNode;
}

/** A dialog that asks for one change, shows why it failed, and closes once it worked. */
export function ActionDialog({ control, form, title, description, submitLabel, busyLabel, destructive, incomplete, onSubmit, errorId, children }: ActionDialogProps) {
  const { error, isSubmitting, submit } = form;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!incomplete && (await submit(onSubmit))) control.onClose();
  };

  return (
    // Not dismissed while the change is being made, so its error isn't lost.
    <Dialog open={control.open} onOpenChange={(isOpen) => !isOpen && !isSubmitting && control.onClose()}>
      <DialogContent onCloseAutoFocus={control.onCloseAutoFocus}>
        {/* min-w-0: the dialog is a grid, and a long name or path mustn't widen it. */}
        <DialogHeader className="min-w-0">
          <DialogTitle className="px-6 leading-snug [overflow-wrap:anywhere] sm:pl-0">{title}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          {children}
          {error !== null && (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={control.onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} busy={isSubmitting} busyLabel={busyLabel} disabled={incomplete}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
