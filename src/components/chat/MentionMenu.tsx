import { useEffect, useLayoutEffect, useRef } from "react";
import { MentionIcon } from "@/components/chat/MentionChips";
import { mentionKey, type MentionItem, type MentionResults } from "@/lib/chat/mentions";
import { pathLabel } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";

const MAX_HEIGHT = 288;
const MIN_HEIGHT = 96;
/** With less room than this above the box, the menu may open under it instead. */
const ENOUGH_ABOVE = 180;
const GAP = 16;

/**
 * Puts the menu above the box it belongs to, no taller than the room there. Near
 * the top of the screen, as on a phone at /chat, it goes under the box if that
 * has more room.
 */
function place(menu: HTMLElement) {
  const box = menu.parentElement!.getBoundingClientRect();
  const page = menu.closest("main")?.getBoundingClientRect();
  // What the on-screen keyboard leaves visible.
  const view = window.visualViewport;
  const viewTop = view?.offsetTop ?? 0;
  const top = Math.max(page?.top ?? 0, viewTop);
  const bottom = Math.min(page?.bottom ?? window.innerHeight, viewTop + (view?.height ?? window.innerHeight));
  const above = box.top - top - GAP;
  const below = bottom - box.bottom - GAP;
  const under = above < ENOUGH_ABOVE && below > above;
  menu.style.top = under ? "calc(100% + 0.5rem)" : "auto";
  menu.style.bottom = under ? "auto" : "calc(100% + 0.5rem)";
  menu.style.maxHeight = `${Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, under ? below : above))}px`;
}

export const mentionOptionId = (listId: string, item: MentionItem) => `${listId}-${mentionKey(item)}`;

interface MentionMenuProps {
  /** The id of the list, which the text box points to. */
  id: string;
  results: MentionResults;
  /** The option Enter would choose. */
  active: MentionItem | undefined;
  /** Said instead of the options when there are none. */
  emptyText: string;
  onActivate: (item: MentionItem) => void;
  onChoose: (item: MentionItem) => void;
}

/**
 * The folders and recordings offered while an "@" is typed. The focus stays in
 * the text box, which handles the keys and points here with aria-activedescendant.
 */
export function MentionMenu({ id, results, active, emptyText, onActivate, onChoose }: MentionMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const activeId = active && mentionOptionId(id, active);

  // After every render: typing can grow the box the menu hangs from.
  useLayoutEffect(() => {
    if (menu.current) place(menu.current);
  });
  useEffect(() => {
    const replace = () => menu.current && place(menu.current);
    window.addEventListener("resize", replace);
    window.addEventListener("scroll", replace, true);
    window.visualViewport?.addEventListener("resize", replace);
    return () => {
      window.removeEventListener("resize", replace);
      window.removeEventListener("scroll", replace, true);
      window.visualViewport?.removeEventListener("resize", replace);
    };
  }, []);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const groups = [
    { label: "Folders", items: results.folders },
    { label: "Recordings", items: results.recordings },
  ].filter((group) => group.items.length > 0);

  return (
    <div
      ref={menu}
      // A press here must not take the focus, and the caret, from the text box.
      onMouseDown={(event) => event.preventDefault()}
      className="absolute inset-x-0 z-20 overflow-y-auto overscroll-contain rounded-xl border border-border dark:border-input bg-popover p-1 text-popover-foreground shadow-lg"
    >
      {groups.length === 0 ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div id={id} role="listbox" aria-label="Folders and recordings">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-labelledby={`${id}-${group.label}`}>
              <div id={`${id}-${group.label}`} role="presentation" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </div>
              {group.items.map((item) => {
                const optionId = mentionOptionId(id, item);
                return (
                  <div
                    key={item.id}
                    id={optionId}
                    role="option"
                    aria-selected={optionId === activeId}
                    onMouseMove={() => onActivate(item)}
                    onClick={() => onChoose(item)}
                    className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5", optionId === activeId && "bg-muted")}
                  >
                    <MentionIcon type={item.type} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{pathLabel(item.path)}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
