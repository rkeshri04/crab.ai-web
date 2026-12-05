import type { Folder } from "@/lib/dashboard";
import { MAX_FOLDER_DEPTH } from "@/lib/validation";

/**
 * The folder tree, built in memory from the flat list get_dashboard_data()
 * returns. The database keeps that list a valid tree, but nothing here relies on
 * it: buildFolderTree() repairs bad data once, so every walk below ends.
 */
export interface FolderTree {
  /** Every folder by id. `parent_id` is its parent in this tree (null at the top level). */
  byId: ReadonlyMap<string, Folder>;
  /** The direct subfolders of each folder, sorted by name; the top level is under null. */
  childrenOf: ReadonlyMap<string | null, readonly Folder[]>;
}

/** What a folder holds, at every depth below it. */
export interface FolderContents {
  folders: number;
  recordings: number;
}

// A fixed locale, so the server and the browser sort alike. "Week 2" comes before "Week 10".
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Indexes the folders. A folder whose parent is missing counts as top-level, and
 * a cycle is cut at one of its folders, so every folder is reachable from the top.
 */
export function buildFolderTree(folders: readonly Folder[]): FolderTree {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const moveToTop = (folder: Folder) => byId.set(folder.id, { ...folder, parent_id: null });

  for (const folder of folders) {
    if (folder.parent_id !== null && !byId.has(folder.parent_id)) moveToTop(folder);
  }

  // Follow each folder upwards. Meeting a folder twice on the same walk is a
  // cycle; meeting one an earlier walk checked means the rest is fine.
  const checked = new Set<string>();
  for (const { id } of folders) {
    const walk = new Set<string>();
    let current = byId.get(id);
    while (current && !checked.has(current.id)) {
      walk.add(current.id);
      if (current.parent_id !== null && walk.has(current.parent_id)) {
        moveToTop(current);
        break;
      }
      current = current.parent_id === null ? undefined : byId.get(current.parent_id);
    }
    for (const seen of walk) checked.add(seen);
  }

  const childrenOf = new Map<string | null, Folder[]>();
  for (const folder of byId.values()) {
    const siblings = childrenOf.get(folder.parent_id);
    if (siblings) siblings.push(folder);
    else childrenOf.set(folder.parent_id, [folder]);
  }
  for (const siblings of childrenOf.values()) {
    siblings.sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
  }

  return { byId, childrenOf };
}

/** Every folder in the order an indented list shows them: each one followed by its subfolders. */
export function listFolders(tree: FolderTree): { folder: Folder; path: Folder[] }[] {
  const below = (parentPath: Folder[]): { folder: Folder; path: Folder[] }[] =>
    (tree.childrenOf.get(parentPath.at(-1)?.id ?? null) ?? []).flatMap((folder) => {
      const path = [...parentPath, folder];
      return [{ folder, path }, ...below(path)];
    });
  return below([]);
}

/** The folders from the top level down to `id`, inclusive. Empty for null or an unknown id. */
export function pathTo(tree: FolderTree, id: string | null): Folder[] {
  const path: Folder[] = [];
  let current = id === null ? undefined : tree.byId.get(id);
  while (current) {
    path.push(current);
    current = current.parent_id === null ? undefined : tree.byId.get(current.parent_id);
  }
  return path.reverse();
}

/** "Home / School / Math" for a path from pathTo(); "Home" for the top level. */
export function pathLabel(path: readonly Folder[]): string {
  return ["Home", ...path.map((folder) => folder.name)].join(" / ");
}

/** The level a folder is on: 1 at the top level, 0 for null (Home) or an unknown id. */
export function depthOf(tree: FolderTree, id: string | null): number {
  return pathTo(tree, id).length;
}

/** The subtree under `id`, one array per level, starting with the folder itself. */
function levelsFrom(tree: FolderTree, id: string): Folder[][] {
  const root = tree.byId.get(id);
  const levels: Folder[][] = [];
  for (let level = root ? [root] : []; level.length > 0; level = level.flatMap((folder) => tree.childrenOf.get(folder.id) ?? [])) {
    levels.push(level);
  }
  return levels;
}

/** The number of levels a folder spans with its subfolders: 1 without any, 0 for an unknown id. */
export function heightOf(tree: FolderTree, id: string): number {
  return levelsFrom(tree, id).length;
}

/** Every folder below `id` (not `id` itself), nearest levels first. */
export function descendantsOf(tree: FolderTree, id: string): Folder[] {
  return levelsFrom(tree, id).slice(1).flat();
}

/**
 * The folders `folderId` can't be moved into: itself, everything below it, and
 * those so deep that its subtree would pass the depth limit. The top level
 * always can take it. Empty for an unknown id. The database is the real guard;
 * this keeps the choices it would refuse from being offered.
 */
export function blockedDestinations(tree: FolderTree, folderId: string): Set<string> {
  const height = heightOf(tree, folderId);
  if (height === 0) return new Set();
  const own = [folderId, ...descendantsOf(tree, folderId).map((folder) => folder.id)];
  const tooDeep = [...tree.byId.keys()].filter((id) => depthOf(tree, id) + height > MAX_FOLDER_DEPTH);
  return new Set([...own, ...tooDeep]);
}

/** The subfolders and recordings of every folder, counted at every depth. */
export function countContents(tree: FolderTree, recordings: readonly { folder_id?: string | null }[]): Map<string, FolderContents> {
  const counts = new Map<string, FolderContents>([...tree.byId.keys()].map((id) => [id, { folders: 0, recordings: 0 }]));

  for (const id of tree.byId.keys()) {
    for (const ancestor of pathTo(tree, id).slice(0, -1)) counts.get(ancestor.id)!.folders += 1;
  }
  for (const recording of recordings) {
    for (const folder of pathTo(tree, recording.folder_id ?? null)) counts.get(folder.id)!.recordings += 1;
  }
  return counts;
}

/** "2 folders · 5 rec.", leaving out what there is none of; "empty" when there is nothing. */
export function describeContents({ folders, recordings }: FolderContents): string {
  const parts = [folders > 0 && `${folders} ${folders === 1 ? "folder" : "folders"}`, recordings > 0 && `${recordings} rec.`];
  return parts.filter(Boolean).join(" · ") || "empty";
}

/**
 * The recordings directly in each folder, in the order given. Those without a
 * folder, or in one the tree doesn't have, are under null (Home).
 */
export function groupByFolder<T extends { folder_id?: string | null }>(tree: FolderTree, recordings: readonly T[]): Map<string | null, T[]> {
  const groups = new Map<string | null, T[]>();
  for (const recording of recordings) {
    const id = recording.folder_id && tree.byId.has(recording.folder_id) ? recording.folder_id : null;
    const group = groups.get(id);
    if (group) group.push(recording);
    else groups.set(id, [recording]);
  }
  return groups;
}

/**
 * The folder a recording is in. Null (Home) when it is in none, when the list
 * doesn't have the recording, or when the tree doesn't have its folder.
 */
export function folderOfRecording(tree: FolderTree, recordings: readonly { id: string; folder_id?: string | null }[], recordingId: string): string | null {
  const folderId = recordings.find((recording) => recording.id === recordingId)?.folder_id;
  return folderId && tree.byId.has(folderId) ? folderId : null;
}
