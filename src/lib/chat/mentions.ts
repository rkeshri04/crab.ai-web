import { listFolders, pathTo, type FolderTree } from "@/lib/folder-tree";
import type { Folder } from "@/lib/dashboard";
import type { ChatMention, StoredMention } from "@/lib/validation";

/** "@" mentions in the chat composer: when the menu opens, and what it offers. */

/** The most the menu offers of each kind, so that neither hides the other. */
export const MENTION_GROUP_LIMIT = 5;
/** Text this long after an "@" is a sentence, not a search. */
const MAX_QUERY_CHARS = 100;

export interface MentionItem extends StoredMention {
  /** The folders it is in, from the top; empty for Home. */
  path: Folder[];
  /** A recording's length. */
  seconds?: number;
}

/** Everything that can be mentioned. */
export interface MentionCatalog {
  /** Each folder followed by its subfolders. */
  folders: MentionItem[];
  /** Newest first. */
  recordings: MentionItem[];
  byKey: ReadonlyMap<string, MentionItem>;
  /** False when the folders and recordings couldn't be read, so a missing item may still exist. */
  complete: boolean;
}

export const mentionKey = ({ type, id }: ChatMention) => `${type}:${id}`;

export function buildMentionCatalog(
  tree: FolderTree,
  recordings: readonly { id: string; title: string; seconds: number; folder_id?: string | null }[],
  complete = true,
): MentionCatalog {
  const folders = listFolders(tree).map(({ folder, path }): MentionItem => ({ type: "folder", id: folder.id, name: folder.name, path: path.slice(0, -1) }));
  const items = recordings.map((r): MentionItem => ({ type: "recording", id: r.id, name: r.title, path: pathTo(tree, r.folder_id ?? null), seconds: r.seconds }));
  return { folders, recordings: items, byKey: new Map([...folders, ...items].map((item) => [mentionKey(item), item])), complete };
}

export interface MentionTrigger {
  /** Where the "@" is. */
  start: number;
  /** What has been typed after it, up to the caret. */
  query: string;
}

/**
 * The "@" being typed at the caret, if any. It counts at the start or after a
 * space, so email addresses don't open the menu. The query may hold spaces,
 * because names do, but doesn't start with one or leave the line.
 */
export function findMentionTrigger(text: string, caret: number): MentionTrigger | null {
  for (let i = Math.min(caret, text.length) - 1; i >= 0 && caret - i <= MAX_QUERY_CHARS + 1; i--) {
    if (text[i] === "\n") break;
    if (text[i] !== "@" || (i > 0 && !/\s/.test(text[i - 1]))) continue;
    const query = text.slice(i + 1, caret);
    return /^\s/.test(query) ? null : { start: i, query };
  }
  return null;
}

/** Text and where the caret goes in it. */
export interface Edit {
  text: string;
  caret: number;
}

/** Puts an "@" in place of the selection, apart from the word before it, as the "@" button does. */
export function insertTrigger(text: string, from: number, to: number): Edit {
  const before = text.slice(0, from);
  const typed = before === "" || /\s$/.test(before) ? "@" : " @";
  return { text: before + typed + text.slice(to), caret: before.length + typed.length };
}

/** Takes out the "@query" a choice was made from; the choice shows as a chip instead. */
export function removeTrigger(text: string, { start, query }: MentionTrigger): Edit {
  const before = text.slice(0, start);
  let after = text.slice(start + 1 + query.length);
  // Otherwise two spaces would meet where it was.
  if (/(^|\s)$/.test(before) && after.startsWith(" ")) after = after.slice(1);
  return { text: before + after, caret: before.length };
}

// Japanese input mixes full-width and half-width forms of the same characters.
const fold = (text: string) => text.normalize("NFKC").toLowerCase();

/** Lower is better; null doesn't match. */
function rank(item: MentionItem, query: string): number | null {
  const name = fold(item.name);
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  const path = fold([...item.path.map((folder) => folder.name), item.name].join(" / "));
  return path.includes(query) ? 2 : null;
}

export interface MentionResults {
  folders: MentionItem[];
  recordings: MentionItem[];
}

/**
 * What the menu offers: matches by name before matches by path, without what is
 * already chosen. With nothing typed, the top-level folders and the newest
 * recordings.
 */
export function searchMentions(catalog: MentionCatalog, query: string, chosen: readonly ChatMention[]): MentionResults {
  const taken = new Set(chosen.map(mentionKey));
  const wanted = fold(query);
  const best = (items: readonly MentionItem[]) =>
    items
      .flatMap((item) => {
        const score = taken.has(mentionKey(item)) ? null : rank(item, wanted);
        return score === null ? [] : [{ item, score }];
      })
      // Stable: equally good matches keep the catalog's order.
      .sort((a, b) => a.score - b.score)
      .slice(0, MENTION_GROUP_LIMIT)
      .map(({ item }) => item);

  return {
    folders: best(wanted ? catalog.folders : catalog.folders.filter((folder) => folder.path.length === 0)),
    recordings: best(catalog.recordings),
  };
}

/**
 * Chosen mentions as their chips show them: under the name the item has now, or,
 * when it is gone, the name it had.
 */
export function describeMentions(catalog: MentionCatalog, mentions: readonly StoredMention[]) {
  return mentions.map((mention) => {
    const item = catalog.byKey.get(mentionKey(mention));
    return { ...mention, name: item?.name ?? mention.name, missing: !item && catalog.complete };
  });
}
