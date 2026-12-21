import { useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { ItemFields, toItemInput, type ItemDraft } from "@/components/planner/ItemFields";
import { useSubmit } from "@/hooks/use-submit";
import type { FolderTree } from "@/lib/folder-tree";
import type { NewPlannerItemInput } from "@/lib/validation";

interface AddItemDialogProps {
  control: DialogControl;
  tree: FolderTree;
  /** The course the page is narrowed to, if any. */
  folderId: string | null;
  /** Resolves with the error to show, or null. */
  onAdd: (input: NewPlannerItemInput) => Promise<string | null>;
}

export function AddItemDialog({ control, tree, folderId, onAdd }: AddItemDialogProps) {
  const form = useSubmit();
  const [draft, setDraft] = useState<ItemDraft>({ type: "assignment", title: "", dueDate: "", dueTime: "", notes: "", folderId });

  return (
    <ActionDialog
      control={control}
      form={form}
      title="Add to Planner"
      description="An exam, quiz, assignment or something to prepare for class."
      submitLabel="Add"
      busyLabel="Adding…"
      incomplete={!draft.title.trim()}
      onSubmit={() => onAdd(toItemInput(draft))}
    >
      {/* The dialog scrolls on a phone only, so the long form scrolls itself above that. */}
      <div className="md:max-h-[60dvh] md:overflow-y-auto md:p-1">
        <ItemFields draft={draft} tree={tree} onChange={(changes) => setDraft((previous) => ({ ...previous, ...changes }))} />
      </div>
    </ActionDialog>
  );
}
