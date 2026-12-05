import type { Folder } from "@/lib/dashboard";
import { pathLabel } from "@/lib/folder-tree";

/**
 * "Home / School / Math" on one line, for a path from pathTo(). When it doesn't
 * fit, the folders on the way are cut short first, so the last one stays readable.
 */
export function FolderPath({ path }: { path: readonly Folder[] }) {
  const last = path.at(-1);
  return (
    <span title={pathLabel(path)} className="flex min-w-0">
      <span className="truncate">{pathLabel(path.slice(0, -1))}</span>
      {last && <span className="max-w-[75%] shrink-0 overflow-hidden text-ellipsis whitespace-pre"> / {last.name}</span>}
    </span>
  );
}
