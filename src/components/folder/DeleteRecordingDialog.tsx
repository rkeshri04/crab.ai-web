import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { useSubmit } from "@/hooks/use-submit";
import { describeTrashingRecording } from "@/lib/trash";

interface DeleteRecordingDialogProps {
  control: DialogControl;
  title: string;
  /** Moves the recording to Trash. Resolves with the error to show, or null. */
  onDelete: () => Promise<string | null>;
}

/** Asks before deleting a recording. */
export function DeleteRecordingDialog({ control, title, onDelete }: DeleteRecordingDialogProps) {
  const form = useSubmit();

  return (
    <ActionDialog
      control={control}
      form={form}
      title={`Delete ${title}?`}
      description={describeTrashingRecording()}
      submitLabel="Delete"
      busyLabel="Deleting…"
      destructive
      onSubmit={onDelete}
    />
  );
}
