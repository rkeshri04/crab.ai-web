"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { DeleteAccountDialog } from "@/components/settings/DeleteAccountDialog";
import { DataSettings } from "@/components/settings/DataSettings";
import { useAuth } from "@/hooks/useAuth";
import { activityLog } from "@/lib/recording/activity";
import { localChunkStore, localMarkStore } from "@/lib/recording/indexedDb";
import { discardLocalCopies } from "@/lib/recording/recovery";
import { useIsClient } from "@/hooks/use-is-client";
import { deleteAccount } from "@/server/actions/profile";

// Covers the wait before the server's first byte, when the browser shows nothing yet.
const EXPORT_PAUSE_MS = 5000;

export function DataSection() {
  const { user, signOut } = useAuth();
  // The server doesn't know the viewer's time zone, which the file's dates are written in.
  const isClient = useIsClient();
  const query = isClient ? `?${new URLSearchParams({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}` : "";
  const exportHref = `/api/export${query}`;
  // Shared by both export links, so only one export is started at a time.
  const [preparingExport, setPreparingExport] = useState(false);
  useEffect(() => {
    if (!preparingExport) return;
    const timer = setTimeout(() => setPreparingExport(false), EXPORT_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [preparingExport]);
  const startExport = (event: MouseEvent) => {
    if (preparingExport) event.preventDefault();
    else setPreparingExport(true);
  };
  // A plain link can't tell when its download begins, so this promises no more than that.
  const exportNotice = preparingExport ? "Preparing your export. It will appear in your downloads." : "";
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
        exportNotice={exportNotice}
        onExport={startExport}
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
        exportNotice={exportNotice}
        onExport={startExport}
        onDelete={remove}
      />
    </>
  );
}
