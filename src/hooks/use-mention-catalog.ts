import { useMemo } from "react";
import { useUserData } from "@/context/UserDataContext";
import { buildMentionCatalog } from "@/lib/chat/mentions";

/** The signed-in user's folders and recordings, as the chat screens mention and cite them. */
export function useMentionCatalog() {
  const { folderTree, recordings, dashboardError } = useUserData();
  return useMemo(() => buildMentionCatalog(folderTree, recordings, dashboardError === null), [folderTree, recordings, dashboardError]);
}
