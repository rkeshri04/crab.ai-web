import { broadcast, useBroadcast } from "@nextshell/web";

type Topic = "auth" | "chats" | "dashboard";

/** A broadcast also reaches the page that sent it, which has already done its part. */
const PAGE_ID = Math.random().toString(36).slice(2);

/** Tell the iOS app's other screens, each a page of its own, that something changed. */
export const tellOtherPages = (topic: Topic) => broadcast(topic, PAGE_ID);

export const useToldByOtherPage = (topic: Topic, onTold: () => void) =>
  useBroadcast(topic, (from) => {
    if (from !== PAGE_ID) onTold();
  });
