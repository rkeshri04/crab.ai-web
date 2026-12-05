import type { Route } from "next";

/** URLs of the app's dynamic pages, and how to read them back from a path. */

/** A folder's page; null is the top level, which is the dashboard at "/". */
export const folderHref = (folderId: string | null) => (folderId === null ? "/" : `/f/${encodeURIComponent(folderId)}`) as Route;

export const recordingHref = (recordingId: string) => `/r/${encodeURIComponent(recordingId)}` as Route;

const idAfter = (prefix: "f" | "r", pathname: string) => {
  const match = new RegExp(`^/${prefix}/([^/]+)/?$`).exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
};

/** The folder id in "/f/[id]", or null for any other path. */
export const folderIdFromPath = (pathname: string) => idAfter("f", pathname);

/** The recording id in "/r/[id]", or null for any other path. */
export const recordingIdFromPath = (pathname: string) => idAfter("r", pathname);

/** The pages that show the dashboard: "/" and every folder. */
export const isDashboardPath = (pathname: string) => pathname === "/" || folderIdFromPath(pathname) !== null;
