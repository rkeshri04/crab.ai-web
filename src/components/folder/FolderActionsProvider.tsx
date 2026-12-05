"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { DialogControl } from "@/components/folder/ActionDialog";
import { DeleteFolderDialog } from "@/components/folder/DeleteFolderDialog";
import { DeleteRecordingDialog } from "@/components/folder/DeleteRecordingDialog";
import { MoveDialog } from "@/components/folder/MoveDialog";
import { RenameFolderDialog } from "@/components/folder/RenameFolderDialog";
import { FolderActionsContext, type FolderActionsContextValue, type ItemAction } from "@/context/FolderActionsContext";
import { useRecovery } from "@/context/RecoveryContext";
import { useUserData } from "@/context/UserDataContext";
import type { Folder, RecordingData } from "@/lib/dashboard";
import { blockedDestinations, folderOfRecording } from "@/lib/folder-tree";
import { routeAfterTrashing } from "@/lib/trash";
import { moveFolder, renameFolder } from "@/server/actions/folders";
import { moveRecording } from "@/server/actions/recordings";
import type { ActionResult } from "@/server/actions/result";
import { trashFolder, trashRecording } from "@/server/actions/trash";

/** The dialog being shown, with its item as it was when the dialog opened. */
type Request =
  | { kind: "folder"; action: "rename" | "move" | "delete"; folder: Folder }
  | { kind: "recording"; action: "move" | "delete"; recording: RecordingData };

/** Returns a function that has `task` run once the next page has been reached. */
function useAfterNavigation(task: () => Promise<void>) {
  const pathname = usePathname();
  const expected = useRef(false);
  useEffect(() => {
    if (!expected.current) return;
    expected.current = false;
    void task();
  }, [pathname, task]);
  return useCallback(() => {
    expected.current = true;
  }, []);
}

/**
 * Owns the dialogs for renaming, moving and deleting, calls the Server Actions
 * and brings the data up to date. It sits above the sidebar and the page, so a
 * dialog stays open when the menu it came from closes.
 */
export function FolderActionsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { folderTree, recordings, refreshDashboard } = useUserData();
  const { recheck } = useRecovery();
  // `key` gives every opening a fresh dialog; a closed one stays to animate out.
  const [dialog, setDialog] = useState<{ key: number; open: boolean; request: Request } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const openAction = useCallback(
    (chosen: ItemAction, focusAfter: HTMLElement | null) => {
      let request: Request;
      if (chosen.kind === "folder") {
        const folder = folderTree.byId.get(chosen.id);
        if (!folder) return;
        request = { kind: chosen.kind, action: chosen.action, folder };
      } else {
        const recording = recordings.find((r) => r.id === chosen.id);
        if (!recording) return;
        request = { kind: chosen.kind, action: chosen.action, recording };
      }
      returnFocus.current = focusAfter;
      setDialog((previous) => ({ key: (previous?.key ?? 0) + 1, open: true, request }));
    },
    [folderTree, recordings],
  );

  const context = useMemo<FolderActionsContextValue>(() => ({ openAction }), [openAction]);

  /** Waits for a change and reads the data again. Resolves with the error to show, or null. */
  const apply = async (change: Promise<ActionResult<null>>) => {
    const { error } = await change;
    if (error !== undefined) {
      // Often something changed elsewhere: show what is there now.
      void refreshDashboard();
      return error;
    }
    await refreshDashboard();
    return null;
  };

  /** Brings everything that shows what is, and isn't, in Trash up to date. */
  const refreshAfterTrashing = useCallback(async () => {
    // Re-renders the server's part of the page (the Trash list) and forgets the pages Back would show again.
    router.refresh();
    void recheck(); // a recording in Trash isn't offered for recovery
    await refreshDashboard();
  }, [router, recheck, refreshDashboard]);

  const refreshAfterLeaving = useAfterNavigation(refreshAfterTrashing);

  /** Moves an item to Trash, leaving its page if that is open. Resolves with the error to show, or null. */
  const trash = useCallback(
    async (kind: "folder" | "recording", id: string) => {
      const { error } = await (kind === "folder" ? trashFolder({ folderId: id }) : trashRecording({ recordingId: id }));
      if (error !== undefined) {
        void refreshDashboard();
        return error;
      }
      // This data is from before the deletion, so it still says where things were.
      const next = routeAfterTrashing(window.location.pathname, { kind, id }, folderTree, recordings);
      if (next === null) {
        await refreshAfterTrashing();
      } else {
        // The data is read once the deleted item's page has been left, so that
        // the page doesn't first report it missing.
        refreshAfterLeaving();
        router.replace(next);
      }
      return null;
    },
    [folderTree, recordings, refreshDashboard, refreshAfterTrashing, refreshAfterLeaving, router],
  );

  const renderDialog = ({ key, open, request }: NonNullable<typeof dialog>) => {
    const control: DialogControl = {
      open,
      onClose: () => setDialog((previous) => previous && { ...previous, open: false }),
      onCloseAutoFocus: (event) => {
        // The button may be gone with its item, or with the phone menu.
        if (!returnFocus.current?.isConnected) return;
        event.preventDefault();
        returnFocus.current.focus();
      },
    };

    if (request.kind === "recording") {
      const { id, title } = request.recording;
      if (request.action === "delete") {
        return <DeleteRecordingDialog key={key} control={control} title={title} onDelete={() => trash("recording", id)} />;
      }
      return (
        <MoveDialog
          key={key}
          control={control}
          kind="recording"
          name={title}
          tree={folderTree}
          currentFolderId={folderOfRecording(folderTree, recordings, id)}
          onMove={(folderId) => apply(moveRecording({ recordingId: id, folderId }))}
        />
      );
    }

    // The folder as it is now; as it was, if it has gone since.
    const folder = folderTree.byId.get(request.folder.id) ?? request.folder;
    switch (request.action) {
      case "rename":
        return (
          <RenameFolderDialog
            key={key}
            control={control}
            currentName={request.folder.name}
            onRename={(name) => apply(renameFolder({ folderId: folder.id, name }))}
          />
        );
      case "move":
        return (
          <MoveDialog
            key={key}
            control={control}
            kind="folder"
            name={folder.name}
            tree={folderTree}
            currentFolderId={folder.parent_id}
            blockedIds={blockedDestinations(folderTree, folder.id)}
            onMove={(parentId) => apply(moveFolder({ folderId: folder.id, parentId }))}
          />
        );
      case "delete":
        return (
          <DeleteFolderDialog
            key={key}
            control={control}
            folderId={folder.id}
            name={request.folder.name}
            tree={folderTree}
            recordings={recordings}
            onDelete={() => trash("folder", folder.id)}
          />
        );
    }
  };

  return (
    <FolderActionsContext.Provider value={context}>
      {children}
      {dialog && renderDialog(dialog)}
    </FolderActionsContext.Provider>
  );
}
