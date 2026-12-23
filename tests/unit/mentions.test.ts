import { describe, expect, it } from "vitest";
import {
  buildMentionCatalog,
  describeMentions,
  findMentionTrigger,
  insertTrigger,
  MENTION_GROUP_LIMIT,
  removeTrigger,
  searchMentions,
} from "@/lib/chat/mentions";
import { buildFolderTree } from "@/lib/folder-tree";

/** The trigger at the "|" in `text`. */
function triggerAt(marked: string) {
  const caret = marked.indexOf("|");
  return findMentionTrigger(marked.replace("|", ""), caret);
}

describe("findMentionTrigger", () => {
  it("finds an @ at the start or after a space or line break", () => {
    expect(triggerAt("@|")).toEqual({ start: 0, query: "" });
    expect(triggerAt("Compare @bio|")).toEqual({ start: 8, query: "bio" });
    expect(triggerAt("Compare\n@bio|")).toEqual({ start: 8, query: "bio" });
    // The full-width space of Japanese input.
    expect(triggerAt("比較　@生物|")).toEqual({ start: 3, query: "生物" });
  });

  it("ignores email addresses", () => {
    expect(triggerAt("mail me@example.com|")).toBeNull();
  });

  it("lets names hold spaces and other @ signs", () => {
    expect(triggerAt("@Cell Energy|")).toEqual({ start: 0, query: "Cell Energy" });
    expect(triggerAt("@me@home|")).toEqual({ start: 0, query: "me@home" });
  });

  it("reads only up to the caret", () => {
    expect(triggerAt("@bi|ology")).toEqual({ start: 0, query: "bi" });
    expect(triggerAt("|@bio")).toBeNull();
  });

  it("takes the nearest @", () => {
    expect(triggerAt("@one and @two|")).toEqual({ start: 9, query: "two" });
  });

  it("doesn't start with a space, cross a line or run on for ever", () => {
    expect(triggerAt("meet @ noon|")).toBeNull();
    expect(triggerAt("@bio\nmore|")).toBeNull();
    expect(triggerAt(`@${"a".repeat(100)}|`)).not.toBeNull();
    expect(triggerAt(`@${"a".repeat(101)}|`)).toBeNull();
  });
});

describe("editing the text", () => {
  it("types an @ apart from the word before it", () => {
    expect(insertTrigger("", 0, 0)).toEqual({ text: "@", caret: 1 });
    expect(insertTrigger("About ", 6, 6)).toEqual({ text: "About @", caret: 7 });
    expect(insertTrigger("About", 5, 5)).toEqual({ text: "About @", caret: 7 });
    expect(insertTrigger("About this", 6, 10)).toEqual({ text: "About @", caret: 7 });
  });

  it("takes the typed query out again", () => {
    expect(removeTrigger("@bio", { start: 0, query: "bio" })).toEqual({ text: "", caret: 0 });
    expect(removeTrigger("Compare @bio", { start: 8, query: "bio" })).toEqual({ text: "Compare ", caret: 8 });
    expect(removeTrigger("Compare @bio with this", { start: 8, query: "bio" })).toEqual({ text: "Compare with this", caret: 8 });
  });
});

const folder = (id: string, name: string, parent_id: string | null = null) => ({ id, name, parent_id, created_at: "", updated_at: "" });
const recording = (id: string, title: string, folder_id: string | null = null) => ({ id, title, folder_id, seconds: 60 });

const catalog = buildMentionCatalog(
  buildFolderTree([folder("school", "School"), folder("bio", "Biology", "school"), folder("art", "Art")]),
  // Newest first, as the dashboard lists them.
  [recording("r1", "Marine biology", null), recording("r2", "Cell Energy", "bio"), recording("r3", "Biology exam", null)],
);

const names = (query: string, chosen: Parameters<typeof searchMentions>[2] = []) => {
  const { folders, recordings } = searchMentions(catalog, query, chosen);
  return { folders: folders.map((f) => f.name), recordings: recordings.map((r) => r.name) };
};

describe("searchMentions", () => {
  it("shows the top-level folders and the newest recordings before anything is typed", () => {
    expect(names("")).toEqual({ folders: ["Art", "School"], recordings: ["Marine biology", "Cell Energy", "Biology exam"] });
  });

  it("ranks a name that starts with the query, then one that holds it, then a path", () => {
    expect(names("bio")).toEqual({ folders: ["Biology"], recordings: ["Biology exam", "Marine biology", "Cell Energy"] });
  });

  it("ignores case and the width of characters, and searches paths", () => {
    expect(names("ＳＣＨＯＯＬ / bio")).toEqual({ folders: ["Biology"], recordings: ["Cell Energy"] });
    expect(names("cell en").recordings).toEqual(["Cell Energy"]);
  });

  it("finds nothing for text that names nothing", () => {
    expect(names("zzz")).toEqual({ folders: [], recordings: [] });
  });

  it("doesn't offer what is chosen", () => {
    expect(names("bio", [{ type: "folder", id: "bio" }]).folders).toEqual([]);
    // The same id of the other kind is something else.
    expect(names("bio", [{ type: "recording", id: "bio" }]).folders).toEqual(["Biology"]);
  });

  it("caps each group by itself", () => {
    const many = Array.from({ length: 20 }, (_, i) => i);
    const big = buildMentionCatalog(
      buildFolderTree(many.map((i) => folder(`f${i}`, `Week ${i}`))),
      many.map((i) => recording(`r${i}`, `Week ${i}`)),
    );
    const { folders, recordings } = searchMentions(big, "week", []);
    expect([folders.length, recordings.length]).toEqual([MENTION_GROUP_LIMIT, MENTION_GROUP_LIMIT]);
  });
});

describe("describeMentions", () => {
  const old = { type: "recording" as const, id: "r2", name: "Old name" };
  const gone = { type: "folder" as const, id: "deleted", name: "Deleted folder" };

  it("uses the name an item has now, and marks one that is gone", () => {
    expect(describeMentions(catalog, [old, gone])).toEqual([
      { ...old, name: "Cell Energy", missing: false },
      { ...gone, missing: true },
    ]);
  });

  it("doesn't call anything gone when the lists couldn't be read", () => {
    expect(describeMentions(buildMentionCatalog(buildFolderTree([]), [], false), [gone])).toEqual([{ ...gone, missing: false }]);
  });
});
