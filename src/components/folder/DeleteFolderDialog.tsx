import { useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import type { RecordingData } from "@/lib/dashboard";
import { countContents, type FolderTree } from "@/lib/folder-tree";
import { useSubmit } from "@/lib/use-submit";

interface DeleteFolderDialogProps {
  control: DialogControl;
  folderId: string;
  name: string;
  tree: FolderTree;
  recordings: readonly RecordingData[];
  /** Deletes the folder. Resolves with the error to show, or null. */
  onDelete: () => Promise<string | null>;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Asks before deleting a folder, saying what goes and where its recordings end up. */
export function DeleteFolderDialog({ control, folderId, name, tree, recordings, onDelete }: DeleteFolderDialogProps) {
  const form = useSubmit();
  // As it was when asked: the data changes under the dialog once the folder is gone.
  const [contents] = useState(() => {
    const parentId = tree.byId.get(folderId)?.parent_id;
    return {
      ...(countContents(tree, recordings).get(folderId) ?? { folders: 0, recordings: 0 }),
      destination: (parentId && tree.byId.get(parentId)?.name) || "Home",
    };
  });

  return (
    <ActionDialog
      control={control}
      form={form}
      title={`Delete ${name}?`}
      description={
        <>
          {contents.folders === 0 && contents.recordings === 0 && "The folder is empty. "}
          {contents.folders > 0 && `${plural(contents.folders, "subfolder")} will be deleted. `}
          {contents.recordings > 0 && (
            <>
              {plural(contents.recordings, "recording")} will move to <em>{contents.destination}</em>.{" "}
            </>
          )}
          This can&apos;t be undone.
        </>
      }
      submitLabel="Delete"
      destructive
      onSubmit={onDelete}
    />
  );
}
