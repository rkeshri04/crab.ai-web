import { useId, useState, type MouseEventHandler } from "react";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSubmit } from "@/hooks/use-submit";
import { isOwnEmail } from "@/lib/account";

interface DeleteAccountDialogProps {
  control: DialogControl;
  /** The account's address, which has to be typed. */
  email: string;
  /** Where the export is downloaded from. */
  exportHref: string;
  /** What to say once an export has been asked for; empty otherwise. */
  exportNotice: string;
  onExport: MouseEventHandler;
  /** Deletes the account. Resolves with the error to show, or null. */
  onDelete: (email: string) => Promise<string | null>;
}

export function DeleteAccountDialog({ control, email, exportHref, exportNotice, onExport, onDelete }: DeleteAccountDialogProps) {
  const [typed, setTyped] = useState("");
  const form = useSubmit();
  const inputId = useId();
  const errorId = useId();

  return (
    <ActionDialog
      control={control}
      form={form}
      title="Delete account"
      description="This permanently deletes your account with all your recordings, transcripts, summaries, folders, chats and Planner items, including what is in Trash. It can't be undone."
      submitLabel="Delete account"
      busyLabel="Deleting…"
      destructive
      incomplete={!isOwnEmail(typed, email)}
      errorId={errorId}
      onSubmit={() => onDelete(typed)}
    >
      <div className="text-sm text-muted-foreground">
        <p>
          Want a copy first?{" "}
          <a
            href={exportHref}
            download
            onClick={onExport}
            aria-disabled={exportNotice !== "" || undefined}
            className="font-medium text-foreground underline underline-offset-4 aria-disabled:opacity-50"
          >
            Export your transcripts and summaries
          </a>
        </p>
        <p role="status" className={exportNotice ? "mt-2" : undefined}>
          {exportNotice}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor={inputId} className="block leading-snug [overflow-wrap:anywhere]">
          Type {email} to confirm
        </Label>
        <Input
          id={inputId}
          type="email"
          // Filled in by the browser, it would confirm nothing.
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={form.error === null ? undefined : errorId}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </div>
    </ActionDialog>
  );
}
