"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { DialogControl } from "@/components/folder/ActionDialog";
import { DeleteFolderDialog } from "@/components/folder/DeleteFolderDialog";
import { MoveDialog } from "@/components/folder/MoveDialog";
import { RenameFolderDialog } from "@/components/folder/RenameFolderDialog";
import { FolderActionsContext, type FolderActionsContextValue, type ItemAction } from "@/context/FolderActionsContext";
import { useUserData } from "@/context/UserDataContext";
import type { Folder, RecordingData } from "@/lib/dashboard";
import { blockedDestinations, folderOfRecording, pathTo } from "@/lib/folder-tree";
import { folderHref, folderIdFromPath } from "@/lib/routes";
import { deleteFolder, moveFolder, renameFolder } from "@/server/actions/folders";
import { moveRecording } from "@/server/actions/recordings";
import type { ActionResult } from "@/server/actions/result";

/** The dialog being shown, with its item as it was when the dialog opened. */
type Request =
  | { action: "rename" | "move" | "delete"; folder: Folder }
  | { action: "move-recording"; recording: RecordingData };

/**
 * Owns the dialogs for renaming, moving and deleting, calls the Server Actions
 * and brings the data up to date. It sits above the sidebar and the page, so a
 * dialog stays open when the menu it came from closes.
 */
export function FolderActionsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { folderTree, recordings, refreshDashboard } = useUserData();
  // `key` gives every opening a fresh dialog; a closed one stays to animate out.
  const [dialog, setDialog] = useState<{ key: number; open: boolean; request: Request } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const openAction = useCallback(
    (chosen: ItemAction, focusAfter: HTMLElement | null) => {
      let request: Request;
      if (chosen.kind === "folder") {
        const folder = folderTree.byId.get(chosen.id);
        if (!folder) return;
        request = { action: chosen.action, folder };
      } else {
        const recording = recordings.find((r) => r.id === chosen.id);
        if (!recording) return;
        request = { action: "move-recording", recording };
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

  // Set when the open page has been deleted: the data is read once it has been left,
  // so that the page doesn't first report its folder missing.
  const refreshOnArrival = useRef(false);
  useEffect(() => {
    if (!refreshOnArrival.current) return;
    refreshOnArrival.current = false;
    void refreshDashboard();
  }, [pathname, refreshDashboard]);

  const remove = async (folder: Folder) => {
    const { error } = await deleteFolder({ folderId: folder.id });
    if (error !== undefined) {
      void refreshDashboard();
      return error;
    }
    // This tree is from before the deletion, so it still says what was inside.
    const openFolderId = folderIdFromPath(window.location.pathname);
    if (pathTo(folderTree, openFolderId).some(({ id }) => id === folder.id)) {
      refreshOnArrival.current = true;
      const current = folderTree.byId.get(folder.id) ?? folder;
      router.replace(folderHref(current.parent_id));
    } else {
      await refreshDashboard();
    }
    return null;
  };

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

    if (request.action === "move-recording") {
      const { id, title } = request.recording;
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
            onDelete={() => remove(folder)}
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
