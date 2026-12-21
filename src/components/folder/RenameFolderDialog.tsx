import { useId, useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { Input } from "@/components/ui/input";
import { useSubmit } from "@/hooks/use-submit";

interface RenameFolderDialogProps {
  control: DialogControl;
  currentName: string;
  /** Renames the folder. Resolves with the error to show, or null. */
  onRename: (name: string) => Promise<string | null>;
}

export function RenameFolderDialog({ control, currentName, onRename }: RenameFolderDialogProps) {
  const [name, setName] = useState(currentName);
  const form = useSubmit();
  const errorId = useId();
  const trimmed = name.trim();

  return (
    <ActionDialog
      control={control}
      form={form}
      title="Rename folder"
      description={`Enter a new name for ${currentName}.`}
      submitLabel="Rename"
      busyLabel="Renaming…"
      incomplete={!trimmed}
      onSubmit={async () => (trimmed === currentName ? null : onRename(trimmed))}
      errorId={errorId}
    >
      <Input
        autoFocus
        // The current name comes selected, so typing replaces it.
        onFocus={(event) => event.currentTarget.select()}
        aria-label="Folder name"
        aria-invalid={form.error !== null}
        aria-describedby={form.error !== null ? errorId : undefined}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          form.clearError();
        }}
      />
    </ActionDialog>
  );
}
