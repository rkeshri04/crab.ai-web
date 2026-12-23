"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NativeBack } from "@/components/layout/NativeBack";
import { PageFrame } from "@/components/layout/PageFrame";
import { DeleteForeverDialog, type DeleteForeverTarget } from "@/components/trash/DeleteForeverDialog";
import { TrashHeader } from "@/components/trash/TrashHeader";
import { TrashList } from "@/components/trash/TrashList";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useUserData } from "@/context/UserDataContext";
import { useSubmit } from "@/hooks/use-submit";
import { activityLog } from "@/lib/recording/activity";
import { localChunkStore, localMarkStore } from "@/lib/recording/indexedDb";
import { discardLocalCopies } from "@/lib/recording/recovery";
import { describeRestore, type TrashEntry } from "@/lib/trash";
import { TRASH_DAYS } from "@/lib/validation";
import { deleteForever, emptyTrash, restoreFromTrash } from "@/server/actions/trash";

interface TrashScreenProps {
  /** Newest first; null if they couldn't be read. */
  entries: TrashEntry[] | null;
  loadError: string | null;
}

/** The Trash page, wired to the router and the Server Actions. */
export function TrashScreen({ entries, loadError }: TrashScreenProps) {
  const router = useRouter();
  const { folderTree, refreshDashboard } = useUserData();
  const restoring = useSubmit();
  const [isReading, startReading] = useTransition();
  const [restored, setRestored] = useState<{ previousName: string; folderId: string | null; name: string } | null>(null);
  // `key` gives every opening a fresh dialog; a closed one stays to animate out.
  const [dialog, setDialog] = useState<{ key: number; open: boolean; target: DeleteForeverTarget } | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The button that opened the dialog; null once what it was for has been deleted. */
  const returnFocus = useRef<HTMLElement | null>(null);

  /** Reads the list again. Its buttons wait until it is here. */
  const reread = () => startReading(() => router.refresh());

  const restore = async (entry: TrashEntry) => {
    setRestored(null);
    setRestoringId(entry.id);
    const worked = await restoring.submit(async () => {
      const result = await restoreFromTrash({ entryId: entry.id });
      if (result.error !== undefined) return result.error;
      await refreshDashboard();
      setRestored({ previousName: entry.name, ...result.data });
      return null;
    });
    // Also after a failure: often the entry was restored or deleted somewhere else.
    reread();
    // The row, and the button that had the focus, are about to go.
    if (worked) heading.current?.focus();
  };

  const ask = (target: DeleteForeverTarget, trigger: HTMLElement) => {
    returnFocus.current = trigger;
    restoring.clearError();
    setRestored(null);
    setDialog((previous) => ({ key: (previous?.key ?? 0) + 1, open: true, target }));
  };

  const destroy = async (target: DeleteForeverTarget) => {
    const result = await ("entry" in target ? deleteForever({ entryId: target.entry.id }) : emptyTrash());
    reread();
    if (result.error !== undefined) return result.error;
    returnFocus.current = null;
    await discardLocalCopies(result.data.recordingIds, { localStore: localChunkStore, localMarks: localMarkStore, activity: activityLog });
    return null;
  };

  const busy = restoring.isSubmitting || isReading;

  return (
    <PageFrame
      className="max-w-4xl"
      header={
        <>
          <NativeBack />
          <TrashHeader
            headingRef={heading}
            action={
              entries &&
              entries.length > 0 && (
                <Button variant="outline" disabled={busy} onClick={(event) => ask({ all: entries }, event.currentTarget)}>
                  Empty Trash
                </Button>
              )
            }
          />
        </>
      }
    >

      {/* Always there, so that screen readers announce what appears in it. */}
      <div role="status">
        {restored && <p className="mb-4 rounded-lg border border-border bg-card p-4 text-sm [overflow-wrap:anywhere]">{describeRestore(restored.previousName, restored, folderTree)}</p>}
      </div>

      {(loadError ?? restoring.error) && (
        <Alert className="mb-4" variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{loadError ?? restoring.error}</AlertDescription>
        </Alert>
      )}

      {entries?.length === 0 && (
        <p className="rounded-lg border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
          Trash is empty. A folder or recording you delete can be restored from here for {TRASH_DAYS} days.
        </p>
      )}

      {entries && entries.length > 0 && (
        <TrashList entries={entries} disabled={busy} restoringId={restoring.isSubmitting ? restoringId : null} onRestore={restore} onDeleteForever={(entry, trigger) => ask({ entry }, trigger)} />
      )}

      {dialog && (
        <DeleteForeverDialog
          key={dialog.key}
          target={dialog.target}
          onDelete={() => destroy(dialog.target)}
          control={{
            open: dialog.open,
            onClose: () => setDialog((previous) => previous && { ...previous, open: false }),
            onCloseAutoFocus: (event) => {
              event.preventDefault();
              (returnFocus.current?.isConnected ? returnFocus.current : heading.current)?.focus();
            },
          }}
        />
      )}
    </PageFrame>
  );
}
