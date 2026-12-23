import type { Route } from "next";

/** URLs of the app's dynamic pages, and how to read them back from a path. */

/** A folder's page; null is the top level, which is the dashboard at "/". */
export const folderHref = (folderId: string | null) => (folderId === null ? "/" : `/f/${encodeURIComponent(folderId)}`) as Route;

/** A recording's page, going to a moment of it if one is given. */
export const recordingHref = (recordingId: string, atSeconds?: number) =>
  `/r/${encodeURIComponent(recordingId)}${atSeconds === undefined ? "" : `?t=${atSeconds}`}` as Route;

/** The moment in a recording's "?t=", in seconds, or null if there is none or it isn't a time. */
export const momentFromParam = (t: string | string[] | undefined) => (typeof t === "string" && /^\d{1,5}$/.test(t) ? Number(t) : null);

export const PLANNER_HREF = "/planner" as Route;

/** The Planner with one item's details open. */
export const plannerItemHref = (itemId: string) => `/planner?item=${encodeURIComponent(itemId)}` as Route;

/** Where a new chat starts, and where every chat is listed. */
export const NEW_CHAT_HREF = "/chat" as Route;

export const chatHref = (chatId: string) => `/c/${encodeURIComponent(chatId)}` as Route;

const idAfter = (prefix: "c" | "f" | "r", pathname: string) => {
  const match = new RegExp(`^/${prefix}/([^/]+)/?$`).exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
};

/** The folder id in "/f/[id]", or null for any other path. */
export const folderIdFromPath = (pathname: string) => idAfter("f", pathname);

/** The recording id in "/r/[id]", or null for any other path. */
export const recordingIdFromPath = (pathname: string) => idAfter("r", pathname);

/** The chat id in "/c/[id]", or null for any other path. */
export const chatIdFromPath = (pathname: string) => idAfter("c", pathname);

/** The pages that show the dashboard: "/" and every folder. */
export const isDashboardPath = (pathname: string) => pathname === "/" || folderIdFromPath(pathname) !== null;
