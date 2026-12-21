import { useId, useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { FolderPicker } from "@/components/folder/FolderPicker";
import { Label } from "@/components/ui/label";
import { useSubmit } from "@/hooks/use-submit";
import type { FolderTree } from "@/lib/folder-tree";
import { MAX_FOLDER_DEPTH } from "@/lib/validation";

interface MoveDialogProps {
  control: DialogControl;
  kind: "folder" | "recording";
  name: string;
  tree: FolderTree;
  /** Where it is now; null is Home. */
  currentFolderId: string | null;
  /** Folders that can't take it (see blockedDestinations). */
  blockedIds?: ReadonlySet<string>;
  /** Moves it. Resolves with the error to show, or null. */
  onMove: (destinationId: string | null) => Promise<string | null>;
}

/** Chooses where a folder or recording goes: a folder, or Home. */
export function MoveDialog({ control, kind, name, tree, currentFolderId, blockedIds, onMove }: MoveDialogProps) {
  // Undefined until the user chooses; null is Home.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const form = useSubmit();
  const id = useId();
  const pickerId = `${id}-destination`;
  const hintId = `${id}-hint`;

  // A folder the tree no longer has (deleted elsewhere) can't be shown or chosen.
  const known = (folderId: string | null) => folderId === null || tree.byId.has(folderId);
  const current = known(currentFolderId) ? currentFolderId : null;
  const destination = chosen !== undefined && known(chosen) ? chosen : current;
  const blocked = blockedIds !== undefined && blockedIds.size > 0;

  return (
    <ActionDialog
      control={control}
      form={form}
      title={`Move ${name}`}
      description={kind === "folder" ? "Everything in the folder moves with it." : "Choose where to keep this recording."}
      submitLabel="Move"
      busyLabel="Moving…"
      incomplete={destination === current}
      onSubmit={() => onMove(destination)}
    >
      <div className="space-y-2">
        <Label htmlFor={pickerId}>Move to</Label>
        <FolderPicker
          id={pickerId}
          tree={tree}
          withHome
          value={destination}
          blockedIds={blockedIds}
          aria-describedby={blocked ? hintId : undefined}
          onChange={(folderId) => {
            setChosen(folderId);
            form.clearError();
          }}
          disabled={form.isSubmitting}
        />
        {blocked && (
          <p id={hintId} className="text-xs text-muted-foreground">
            Greyed-out folders can&apos;t take it: a folder can&apos;t go inside itself, or end up more than {MAX_FOLDER_DEPTH} levels
            deep.
          </p>
        )}
      </div>
    </ActionDialog>
  );
}
