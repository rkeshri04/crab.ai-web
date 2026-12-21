import { useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { useSubmit } from "@/hooks/use-submit";
import type { RecordingData } from "@/lib/dashboard";
import { countContents, type FolderTree } from "@/lib/folder-tree";
import { describeTrashingFolder } from "@/lib/trash";

interface DeleteFolderDialogProps {
  control: DialogControl;
  folderId: string;
  name: string;
  tree: FolderTree;
  recordings: readonly RecordingData[];
  /** Moves the folder to Trash. Resolves with the error to show, or null. */
  onDelete: () => Promise<string | null>;
}

/** Asks before deleting a folder, saying what goes to Trash with it. */
export function DeleteFolderDialog({ control, folderId, name, tree, recordings, onDelete }: DeleteFolderDialogProps) {
  const form = useSubmit();
  // As it was when asked: the data changes under the dialog once the folder is gone.
  const [contents] = useState(() => countContents(tree, recordings).get(folderId) ?? { folders: 0, recordings: 0 });

  return (
    <ActionDialog
      control={control}
      form={form}
      title={`Delete ${name}?`}
      description={describeTrashingFolder(contents)}
      submitLabel="Delete"
      busyLabel="Deleting…"
      destructive
      onSubmit={onDelete}
    />
  );
}
