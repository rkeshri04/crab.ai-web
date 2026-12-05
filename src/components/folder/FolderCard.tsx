import Link from "next/link";
import { Folder as FolderIcon } from "lucide-react";
import type { Folder } from "@/lib/dashboard";
import { describeContents, type FolderContents } from "@/lib/folder-tree";
import { folderHref } from "@/lib/routes";

/** A folder on the dashboard: opens it, and says how much it holds at every depth. */
export function FolderCard({ folder, contents }: { folder: Folder; contents: FolderContents }) {
  return (
    <Link
      href={folderHref(folder.id)}
      className="block rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-2">
        <FolderIcon aria-hidden className="w-4 h-4 shrink-0 text-primary" />
        <span title={folder.name} className="truncate font-medium">
          {folder.name}
        </span>
      </span>
      <span className="mt-1 block truncate text-xs text-muted-foreground">{describeContents(contents)}</span>
    </Link>
  );
}
