"use client";

import { useRef, useState } from "react";
import { DeleteAccountDialog } from "@/components/settings/DeleteAccountDialog";
import { DataSettings } from "@/components/settings/DataSettings";
import { useAuth } from "@/hooks/useAuth";
import { activityLog } from "@/lib/recording/activity";
import { localChunkStore, localMarkStore } from "@/lib/recording/indexedDb";
import { discardLocalCopies } from "@/lib/recording/recovery";
import { useIsClient } from "@/hooks/use-is-client";
import { deleteAccount } from "@/server/actions/profile";

export function DataSection() {
  const { user, signOut } = useAuth();
  // The server doesn't know the viewer's time zone, which the file's dates are written in.
  const isClient = useIsClient();
  const query = isClient ? `?${new URLSearchParams({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}` : "";
  const exportHref = `/api/export${query}`;
  // `attempt` starts each opening with an empty field.
  const [dialog, setDialog] = useState({ open: false, attempt: 0 });
  const deleteButton = useRef<HTMLButtonElement>(null);

  const remove = async (email: string) => {
    const result = await deleteAccount({ email });
    if (result.error !== undefined) return result.error;
    // Before signing out, which leaves this page.
    await discardLocalCopies(result.data.recordingIds, { localStore: localChunkStore, localMarks: localMarkStore, activity: activityLog });
    await signOut();
    return null;
  };

  return (
    <>
      <DataSettings
        exportHref={exportHref}
        deleteButtonRef={deleteButton}
        onDeleteAccount={() => setDialog(({ attempt }) => ({ open: true, attempt: attempt + 1 }))}
      />
      <DeleteAccountDialog
        key={dialog.attempt}
        control={{
          open: dialog.open,
          onClose: () => setDialog((current) => ({ ...current, open: false })),
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            deleteButton.current?.focus();
          },
        }}
        email={user?.email ?? ""}
        exportHref={exportHref}
        onDelete={remove}
      />
    </>
  );
}
