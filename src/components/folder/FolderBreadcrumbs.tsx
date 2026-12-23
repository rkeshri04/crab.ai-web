import { useState, type ReactNode } from "react";
import { NativeBack } from "@/components/layout/NativeBack";
import { CrumbMenu } from "@/components/folder/CrumbMenu";
import type { Folder } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

/** Longer paths show only the parent and the current folder after Home, until expanded. */
const MAX_SHOWN = 3;

const linkClass = "rounded-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Crumb({ children, first, className }: { children: ReactNode; first?: boolean; className?: string }) {
  return (
    <li className={cn("flex items-center", className)}>
      {!first && (
        <span aria-hidden className="px-2">
          /
        </span>
      )}
      {children}
    </li>
  );
}

interface FolderBreadcrumbsProps {
  /** From the top level down to a folder (see pathTo). */
  path: readonly Folder[];
  /** Set when the page is a recording inside the last folder, not the folder itself: its crumb is then a menu too. */
  recordingId?: string;
  className?: string;
}

/**
 * "Home / … / parent / current", where each crumb but the open folder's opens a
 * menu of what that folder holds. Give it a `key` per folder, so an expanded path
 * closes again on the next one.
 */
export function FolderBreadcrumbs({ path, recordingId, className }: FolderBreadcrumbsProps) {
  const [expanded, setExpanded] = useState(false);
  const collapsed = !expanded && path.length > MAX_SHOWN;
  const shown = collapsed ? path.slice(-2) : path;
  const here = { folderIds: new Set(path.map((folder) => folder.id)), recordingId };

  return (
    <nav aria-label="Breadcrumb" className={cn("native:flex native:items-center", className)}>
      <NativeBack />
      <ol className={cn("flex min-w-0 items-center text-sm text-muted-foreground", expanded && "flex-wrap gap-y-1")}>
        <Crumb first className="shrink-0">
          <CrumbMenu folder={null} here={here} className={linkClass} />
        </Crumb>
        {collapsed && (
          <Crumb className="shrink-0">
            <button type="button" className={cn(linkClass, "px-1")} aria-label="Show the full path" onClick={() => setExpanded(true)}>
              …
            </button>
          </Crumb>
        )}
        {shown.map((folder, index) => (
          // min-w-0 lets long names truncate instead of widening the page.
          <Crumb key={folder.id} className="min-w-0">
            {index === shown.length - 1 && recordingId === undefined ? (
              <span aria-current="page" title={folder.name} className="max-w-48 truncate font-medium text-foreground">
                {folder.name}
              </span>
            ) : (
              <CrumbMenu folder={folder} here={here} className={linkClass} />
            )}
          </Crumb>
        ))}
      </ol>
    </nav>
  );
}
