import { useId, useState } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { Input } from "@/components/ui/input";
import { useSubmit } from "@/hooks/use-submit";
import { MAX_CHAT_TITLE_CHARS } from "@/lib/validation";

interface RenameChatDialogProps {
  control: DialogControl;
  currentTitle: string;
  /** Renames the chat. Resolves with the error to show, or null. */
  onRename: (title: string) => Promise<string | null>;
}

export function RenameChatDialog({ control, currentTitle, onRename }: RenameChatDialogProps) {
  const [title, setTitle] = useState(currentTitle);
  const form = useSubmit();
  const errorId = useId();
  const trimmed = title.trim();

  return (
    <ActionDialog
      control={control}
      form={form}
      title="Rename chat"
      description={`Enter a new name for ${currentTitle}.`}
      submitLabel="Rename"
      busyLabel="Renaming…"
      incomplete={!trimmed}
      onSubmit={async () => (trimmed === currentTitle ? null : onRename(trimmed))}
      errorId={errorId}
    >
      <Input
        autoFocus
        // The current name comes selected, so typing replaces it.
        onFocus={(event) => event.currentTarget.select()}
        aria-label="Chat name"
        aria-invalid={form.error !== null}
        aria-describedby={form.error !== null ? errorId : undefined}
        maxLength={MAX_CHAT_TITLE_CHARS}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          form.clearError();
        }}
      />
    </ActionDialog>
  );
}
