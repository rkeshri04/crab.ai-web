import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { useSubmit } from "@/hooks/use-submit";

interface DeleteChatDialogProps {
  control: DialogControl;
  title: string;
  /** Deletes the chat. Resolves with the error to show, or null. */
  onDelete: () => Promise<string | null>;
}

/** Asks before deleting a chat, which can't be undone. */
export function DeleteChatDialog({ control, title, onDelete }: DeleteChatDialogProps) {
  const form = useSubmit();

  return (
    <ActionDialog
      control={control}
      form={form}
      title={`Delete ${title}?`}
      description="The chat and its messages are deleted for good. Your recordings aren't affected."
      submitLabel="Delete"
      busyLabel="Deleting…"
      destructive
      onSubmit={onDelete}
    />
  );
}
