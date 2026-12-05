import { createContext, useContext } from "react";

/** Something the user chose from a chat's menu. */
export interface ChatAction {
  action: "rename" | "delete";
  id: string;
  title: string;
}

/**
 * Renaming and deleting chats, from any menu in the app. Provided by
 * src/components/chat/ChatActionsProvider.tsx, which owns the dialogs.
 */
export interface ChatActionsContextValue {
  /** Opens the dialog for an action. Focus goes back to `returnFocus` when it closes. */
  openChatAction: (action: ChatAction, returnFocus: HTMLElement | null) => void;
}

export const ChatActionsContext = createContext<ChatActionsContextValue | undefined>(undefined);

export function useChatActions() {
  const ctx = useContext(ChatActionsContext);
  if (!ctx) throw new Error("useChatActions must be used within a ChatActionsProvider");
  return ctx;
}
