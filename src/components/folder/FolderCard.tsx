import { Folder as FolderIcon } from "lucide-react";
import { ItemMenu } from "@/components/folder/ItemMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import type { Folder } from "@/lib/dashboard";
import { describeContents, type FolderContents } from "@/lib/folder-tree";
import { folderHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** A folder on the dashboard: opens it, says how much it holds at every depth, and has its menu. */
export function FolderCard({ folder, contents, pending }: { folder: Folder; contents: FolderContents; pending?: boolean }) {
  return (
    <div className="relative">
      <AppLink
        href={folderHref(folder.id)}
        className={cn(
          "block rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[pending]:border-primary data-[pending]:bg-primary/5",
          pendingPulse,
        )}
      >
        <span className="flex items-center gap-2 pr-7">
          <FolderIcon aria-hidden className="w-4 h-4 shrink-0 text-primary" />
          <span title={folder.name} className="truncate font-medium">
            {folder.name}
          </span>
        </span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">{describeContents(contents)}</span>
      </AppLink>
      <ItemMenu kind="folder" id={folder.id} name={folder.name} disabled={pending} className="absolute right-1.5 top-1.5 text-muted-foreground" />
    </div>
  );
}
