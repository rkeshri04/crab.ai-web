import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSubmit } from "@/hooks/use-submit";

interface NewFolderModalProps {
  open: boolean;
  onClose: () => void;
  /** Where the folder will be created, e.g. "Home / School". */
  location: string;
  /** Creates the folder. Resolves with the error to show, or null. */
  onCreate: (name: string) => Promise<string | null>;
}

export function NewFolderModal({ open, onClose, location, onCreate }: NewFolderModalProps) {
  const [name, setName] = useState("");
  const { error, isSubmitting, submit, clearError } = useSubmit();

  const close = () => {
    setName("");
    clearError();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim() && (await submit(() => onCreate(name.trim())))) close();
  };

  return (
    // Not dismissed while the folder is being created, so its error isn't lost.
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !isSubmitting && close()}>
      <DialogContent>
        <DialogHeader className="min-w-0">
          <DialogTitle>Create new folder</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">It will be created in {location}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Input
              autoFocus
              aria-label="Folder name"
              aria-invalid={error !== null}
              aria-describedby={error !== null ? "new-folder-error" : undefined}
              placeholder="Folder name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clearError();
              }}
            />
            {error !== null && (
              <p id="new-folder-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" busy={isSubmitting} busyLabel="Creating…" disabled={!name.trim()}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
