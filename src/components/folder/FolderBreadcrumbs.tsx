import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { Folder } from "@/lib/dashboard";
import { folderHref } from "@/lib/routes";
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

/**
 * "Home / … / parent / current". `path` runs from the top level to the open
 * folder (see pathTo). Give it a `key` per folder, so an expanded path closes
 * again on the next one.
 */
export function FolderBreadcrumbs({ path, className }: { path: readonly Folder[]; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const collapsed = !expanded && path.length > MAX_SHOWN;
  const shown = collapsed ? path.slice(-2) : path;

  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className={cn("flex items-center text-sm text-muted-foreground", expanded && "flex-wrap gap-y-1")}>
        <Crumb first className="shrink-0">
          <Link href="/" className={linkClass}>
            Home
          </Link>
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
            {index === shown.length - 1 ? (
              <span aria-current="page" title={folder.name} className="max-w-48 truncate font-medium text-foreground">
                {folder.name}
              </span>
            ) : (
              <Link href={folderHref(folder.id)} title={folder.name} className={cn(linkClass, "max-w-48 truncate")}>
                {folder.name}
              </Link>
            )}
          </Crumb>
        ))}
      </ol>
    </nav>
  );
}
