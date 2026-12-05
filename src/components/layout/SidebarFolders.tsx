import { useState } from "react";
import { ChevronRight, FileText, Folder as FolderIcon } from "lucide-react";
import { ItemMenu } from "@/components/folder/ItemMenu";
import type { SidebarView } from "@/components/layout/Sidebar";
import type { Folder, RecordingData } from "@/lib/dashboard";
import { groupByFolder, pathTo, type FolderTree } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";

/** Levels that are indented further than the one above; deeper ones line up, to leave room for names. */
const INDENTED_LEVELS = 6;

const rowClass = (active: boolean) =>
  cn(
    "group flex items-center rounded-md text-sm",
    active
      ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
  );

const rowButtonClass = "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * With a mouse, a row's dots show while it is hovered, has keyboard focus or has
 * its menu open. Touch screens have no hover, so there they always show.
 */
const rowMenuClass =
  "h-9 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100";

/**
 * Which folders are open. Top-level ones start open and deeper ones closed.
 * Opening a folder or a recording also opens the folders that lead to it; after
 * that, the user can close them again.
 */
export function useFolderExpansion(
  tree: FolderTree,
  recordings: readonly RecordingData[],
  activeFolderId: string | undefined,
  activeRecordingId: string | undefined,
) {
  // The folders leading to the open item: for a recording, its own folder too.
  const recordingFolderId = recordings.find((r) => r.id === activeRecordingId)?.folder_id;
  const leading = activeFolderId ? pathTo(tree, activeFolderId).slice(0, -1) : pathTo(tree, recordingFolderId ?? null);
  const leadingIds = leading.map((folder) => folder.id);
  const revealKey = [activeFolderId ?? activeRecordingId, ...leadingIds].join();

  const [state, setState] = useState({ revealKey: "", chosen: {} as Record<string, boolean> });
  // Adjusted while rendering, so the tree never shows without the open item.
  if (state.revealKey !== revealKey) {
    setState({ revealKey, chosen: { ...state.chosen, ...Object.fromEntries(leadingIds.map((id) => [id, true])) } });
  }

  const isExpanded = (folder: Folder) => state.chosen[folder.id] ?? folder.parent_id === null;
  const toggle = (folder: Folder) =>
    setState((previous) => ({ ...previous, chosen: { ...previous.chosen, [folder.id]: !isExpanded(folder) } }));

  return { isExpanded, toggle };
}

interface SidebarFoldersProps {
  tree: FolderTree;
  recordings: readonly RecordingData[];
  expansion: ReturnType<typeof useFolderExpansion>;
  activeFolderId?: string;
  activeRecordingId?: string;
  onNavigate: (view: SidebarView, id: string) => void;
  onItemAction?: () => void;
}

/** The folder tree with each folder's recordings, then the recordings that are in no folder. */
export function SidebarFolders({ tree, recordings, expansion, activeFolderId, activeRecordingId, onNavigate, onItemAction }: SidebarFoldersProps) {
  const recordingsIn = groupByFolder(tree, recordings);

  const recordingItem = (recording: RecordingData) => {
    const active = activeRecordingId === recording.id;
    return (
      <li key={recording.id}>
        <div className={cn(rowClass(active), !active && "font-medium")}>
          <button
            type="button"
            className={cn(rowButtonClass, "pl-8 pr-1")}
            aria-current={active ? "page" : undefined}
            title={recording.title}
            onClick={() => onNavigate("recording", recording.id)}
          >
            <FileText aria-hidden className="w-4 h-4 shrink-0" />
            <span className="truncate">{recording.title}</span>
          </button>
          <ItemMenu kind="recording" id={recording.id} name={recording.title} onChoose={onItemAction} className={rowMenuClass} />
        </div>
      </li>
    );
  };

  const folderItem = (folder: Folder, level: number) => {
    const subfolders = tree.childrenOf.get(folder.id) ?? [];
    const own = recordingsIn.get(folder.id) ?? [];
    const expandable = subfolders.length > 0 || own.length > 0;
    const expanded = expandable && expansion.isExpanded(folder);
    const active = activeFolderId === folder.id;

    return (
      <li key={folder.id}>
        <div className={rowClass(active)}>
          {expandable ? (
            <button
              type="button"
              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${folder.name}`}
              onClick={() => expansion.toggle(folder)}
            >
              <ChevronRight aria-hidden className={cn("w-3 h-3 transition-transform", expanded && "rotate-90")} />
            </button>
          ) : (
            <span className="w-8 shrink-0" />
          )}
          <button
            type="button"
            className={cn(rowButtonClass, "pr-1")}
            aria-current={active ? "page" : undefined}
            title={folder.name}
            onClick={() => onNavigate("folder", folder.id)}
          >
            <FolderIcon aria-hidden className="w-4 h-4 shrink-0" />
            <span className="truncate">{folder.name}</span>
          </button>
          <ItemMenu kind="folder" id={folder.id} name={folder.name} onChoose={onItemAction} className={rowMenuClass} />
        </div>
        {expanded && (
          <ul className={cn("space-y-1 pt-1", level < INDENTED_LEVELS && "ml-3")}>
            {subfolders.map((subfolder) => folderItem(subfolder, level + 1))}
            {own.map(recordingItem)}
          </ul>
        )}
      </li>
    );
  };

  return (
    <ul className="mt-1 space-y-1">
      {(tree.childrenOf.get(null) ?? []).map((folder) => folderItem(folder, 1))}
      {recordingsIn.get(null)?.map(recordingItem)}
    </ul>
  );
}
