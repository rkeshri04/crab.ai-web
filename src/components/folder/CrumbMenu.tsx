import { useState } from "react";
import { Check, ChevronDown, ChevronRight, FileText, Folder as FolderIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AppLink } from "@/components/layout/AppLink";
import { useUserData } from "@/context/UserDataContext";
import type { Folder } from "@/lib/dashboard";
import { groupByFolder } from "@/lib/folder-tree";
import { folderHref, recordingHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** A phone has no room for a menu beside a menu, so there a folder opens in place. */
const NARROW_SCREEN = "(max-width: 767px)";

const menuClass = "w-64 max-w-[calc(100vw-1rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto";

interface Here {
  /** The folders on the way to the open page. */
  folderIds: ReadonlySet<string>;
  /** The open recording, if the page is one. */
  recordingId?: string;
}

/** What one folder holds: a link to it, its subfolders, then its recordings. Null is Home. */
function FolderEntries({ folder, here, inPlace, depth = 0 }: { folder: Folder | null; here: Here; inPlace: boolean; depth?: number }) {
  const { folderTree, recordings } = useUserData();
  const folders = folderTree.childrenOf.get(folder?.id ?? null) ?? [];
  const files = groupByFolder(folderTree, recordings).get(folder?.id ?? null) ?? [];
  const indent = { paddingLeft: `${0.5 + depth}rem` };

  return (
    <>
      <DropdownMenuItem asChild style={indent} className="font-medium">
        <AppLink href={folderHref(folder?.id ?? null)}>Open {folder?.name ?? "Home"}</AppLink>
      </DropdownMenuItem>
      {(folders.length > 0 || files.length > 0) && <DropdownMenuSeparator />}
      {folders.map((child) => (
        <Subfolder key={child.id} folder={child} here={here} inPlace={inPlace} depth={depth} />
      ))}
      {files.map((recording) => {
        const current = recording.id === here.recordingId;
        return (
          <DropdownMenuItem key={recording.id} asChild style={indent}>
            <AppLink href={recordingHref(recording.id)} title={recording.title} aria-current={current ? "page" : undefined}>
              <FileText aria-hidden />
              <span className="truncate">{recording.title}</span>
              {current && <Check aria-hidden className="ml-auto" />}
            </AppLink>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

function Subfolder({ folder, here, inPlace, depth }: { folder: Folder; here: Here; inPlace: boolean; depth: number }) {
  const [expanded, setExpanded] = useState(false);
  const onPath = here.folderIds.has(folder.id);
  const label = (
    <>
      <FolderIcon aria-hidden />
      <span title={folder.name} className={cn("truncate", onPath && "font-medium")}>
        {folder.name}
      </span>
    </>
  );

  if (!inPlace) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger aria-current={onPath || undefined}>{label}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className={menuClass}>
          <FolderEntries folder={folder} here={here} inPlace={false} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  }

  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <>
      <DropdownMenuItem
        aria-expanded={expanded}
        aria-current={onPath || undefined}
        style={{ paddingLeft: `${0.5 + depth}rem` }}
        onSelect={(event) => {
          event.preventDefault(); // the menu stays open
          setExpanded(!expanded);
        }}
      >
        {label}
        <Chevron aria-hidden className="ml-auto" />
      </DropdownMenuItem>
      {expanded && <FolderEntries folder={folder} here={here} inPlace depth={depth + 1} />}
    </>
  );
}

/** Only rendered while the menu is open, and so only in the browser. */
function MenuBody(props: { folder: Folder | null; here: Here }) {
  const [inPlace] = useState(() => window.matchMedia(NARROW_SCREEN).matches);
  return <FolderEntries {...props} inPlace={inPlace} />;
}

interface CrumbMenuProps {
  /** The folder whose contents the menu lists; null is Home. */
  folder: Folder | null;
  here: Here;
  className?: string;
}

/** A crumb that opens the contents of its folder. */
export function CrumbMenu({ folder, here, className }: CrumbMenuProps) {
  const name = folder?.name ?? "Home";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn("flex min-w-0 items-center gap-1", className)} title={name}>
        <span className="max-w-48 truncate">{name}</span>
        <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={menuClass}>
        <MenuBody folder={folder} here={here} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
