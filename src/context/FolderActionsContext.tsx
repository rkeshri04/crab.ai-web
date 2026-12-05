import { createContext, useContext } from "react";

/** Something the user chose from an item's menu. */
export type ItemAction =
  | { kind: "folder"; id: string; action: "rename" | "move" | "delete" }
  | { kind: "recording"; id: string; action: "move" | "delete" };

/**
 * Renaming, moving and deleting, from any menu in the app. Provided by
 * src/components/folder/FolderActionsProvider.tsx, which owns the dialogs.
 */
export interface FolderActionsContextValue {
  /** Opens the dialog for an action. Focus goes back to `returnFocus` when it closes. */
  openAction: (action: ItemAction, returnFocus: HTMLElement | null) => void;
}

export const FolderActionsContext = createContext<FolderActionsContextValue | undefined>(undefined);

export function useFolderActions() {
  const ctx = useContext(FolderActionsContext);
  if (!ctx) throw new Error("useFolderActions must be used within a FolderActionsProvider");
  return ctx;
}
