"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DeleteChatDialog } from "@/components/chat/DeleteChatDialog";
import { RenameChatDialog } from "@/components/chat/RenameChatDialog";
import type { DialogControl } from "@/components/folder/ActionDialog";
import { ChatActionsContext, type ChatAction, type ChatActionsContextValue } from "@/context/ChatActionsContext";
import { useChatAnswers } from "@/context/ChatAnswersContext";
import { useChatList } from "@/context/ChatListContext";
import { chatHref, NEW_CHAT_HREF } from "@/lib/routes";
import { useNavigation } from "@/context/NavigationContext";
import { useAfterNavigation } from "@/hooks/use-after-navigation";
import { deleteChat, renameChat } from "@/server/actions/chats";

/**
 * Owns the dialogs for renaming and deleting chats, calls the Server Actions and
 * brings the list and pages up to date. It sits above the sidebar and the page,
 * so a dialog stays open when the menu it came from closes.
 */
export function ChatActionsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { navigate } = useNavigation();
  const { refresh } = useChatList();
  const { forget } = useChatAnswers();
  // `key` gives every opening a fresh dialog; a closed one stays to animate out.
  const [dialog, setDialog] = useState<{ key: number; open: boolean; chat: ChatAction } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const openChatAction = useCallback((chat: ChatAction, focusAfter: HTMLElement | null) => {
    returnFocus.current = focusAfter;
    setDialog((previous) => ({ key: (previous?.key ?? 0) + 1, open: true, chat }));
  }, []);

  const context = useMemo<ChatActionsContextValue>(() => ({ openChatAction }), [openChatAction]);

  /** Re-renders the server's part of the page and forgets the pages Back would show again. */
  const refreshPages = useCallback(() => router.refresh(), [router]);
  const refreshAfterLeaving = useAfterNavigation(refreshPages);

  const rename = async (chatId: string, title: string) => {
    const { error } = await renameChat({ chatId, title });
    if (error !== undefined) {
      // Often something changed elsewhere: show what is there now.
      void refresh();
      return error;
    }
    await refresh();
    refreshPages();
    return null;
  };

  const remove = async (chatId: string) => {
    const { error } = await deleteChat({ chatId });
    if (error !== undefined) {
      void refresh();
      return error;
    }
    if (window.location.pathname === chatHref(chatId)) {
      // Refreshed once the page has been left, so that it doesn't first report the chat missing.
      refreshAfterLeaving();
      navigate(NEW_CHAT_HREF, { replace: true });
    } else {
      refreshPages();
    }
    forget(chatId);
    await refresh();
    return null;
  };

  const renderDialog = ({ key, open, chat }: NonNullable<typeof dialog>) => {
    const control: DialogControl = {
      open,
      onClose: () => setDialog((previous) => previous && { ...previous, open: false }),
      onCloseAutoFocus: (event) => {
        // The button may be gone with its chat, or with the phone menu.
        if (!returnFocus.current?.isConnected) return;
        event.preventDefault();
        returnFocus.current.focus();
      },
    };
    return chat.action === "rename" ? (
      <RenameChatDialog key={key} control={control} currentTitle={chat.title} onRename={(title) => rename(chat.id, title)} />
    ) : (
      <DeleteChatDialog key={key} control={control} title={chat.title} onDelete={() => remove(chat.id)} />
    );
  };

  return (
    <ChatActionsContext.Provider value={context}>
      {children}
      {dialog && renderDialog(dialog)}
    </ChatActionsContext.Provider>
  );
}
