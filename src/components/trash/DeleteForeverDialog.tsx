import { useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { useSubmit } from "@/hooks/use-submit";
import { describeEmptying, describeLosingEntry, type TrashEntry } from "@/lib/trash";

/** One entry, or everything in Trash. */
export type DeleteForeverTarget = { entry: TrashEntry } | { all: readonly TrashEntry[] };

interface DeleteForeverDialogProps {
  control: DialogControl;
  target: DeleteForeverTarget;
  /** Deletes the target for good. Resolves with the error to show, or null. */
  onDelete: () => Promise<string | null>;
}

/** Asks before deleting for good, saying what is lost. */
export function DeleteForeverDialog({ control, target, onDelete }: DeleteForeverDialogProps) {
  const form = useSubmit();
  // As it was when asked: the list changes under the dialog once it is done.
  const [text] = useState(() =>
    "entry" in target
      ? { title: `Delete ${target.entry.name} forever?`, description: describeLosingEntry(target.entry), submitLabel: "Delete forever", busyLabel: "Deleting…" }
      : { title: "Empty Trash?", description: describeEmptying(target.all), submitLabel: "Empty Trash", busyLabel: "Emptying…" },
  );

  return <ActionDialog control={control} form={form} {...text} destructive onSubmit={onDelete} />;
}
