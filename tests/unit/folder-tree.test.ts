import { describe, expect, it } from "vitest";
import type { Folder } from "@/lib/dashboard";
import { MAX_FOLDER_DEPTH } from "@/lib/validation";
import { blockedDestinations, buildFolderTree, countContents, depthOf, describeContents, descendantsOf, folderOfRecording, groupByFolder, heightOf, listFolders, pathLabel, pathTo, type FolderTree } from "@/lib/folder-tree";

const folder = (id: string, parent_id: string | null = null, name = id): Folder => ({
  id,
  name,
  parent_id,
  created_at: "2026-01-10T14:00:00+00:00",
  updated_at: "2026-01-10T14:00:00+00:00",
});

const ids = (folders: readonly Folder[]) => folders.map((f) => f.id);
const childIds = (tree: FolderTree, id: string | null) => ids(tree.childrenOf.get(id) ?? []);

// school ─┬─ math ─── algebra ─── week1
//         └─ art
// work
const sample = [
  folder("week1", "algebra"),
  folder("school"),
  folder("math", "school"),
  folder("work"),
  folder("algebra", "math"),
  folder("art", "school"),
];

describe("buildFolderTree", () => {
  it("handles no folders", () => {
    const tree = buildFolderTree([]);
    expect(tree.byId.size).toBe(0);
    expect(childIds(tree, null)).toEqual([]);
  });

  it("indexes several roots and their subfolders, whatever the order of the list", () => {
    const tree = buildFolderTree(sample);
    expect(childIds(tree, null)).toEqual(["school", "work"]);
    expect(childIds(tree, "school")).toEqual(["art", "math"]);
    expect(childIds(tree, "week1")).toEqual([]);
  });

  it("sorts siblings by name, ignoring case and reading numbers as numbers", () => {
    const tree = buildFolderTree([folder("a", null, "week 10"), folder("b", null, "Week 2"), folder("c", null, "algebra")]);
    expect(childIds(tree, null)).toEqual(["c", "b", "a"]);
  });

  it("treats a folder with a missing parent as top-level", () => {
    const tree = buildFolderTree([folder("orphan", "gone"), folder("child", "orphan")]);
    expect(childIds(tree, null)).toEqual(["orphan"]);
    expect(tree.byId.get("orphan")?.parent_id).toBeNull();
    expect(ids(pathTo(tree, "child"))).toEqual(["orphan", "child"]);
  });

  it.each([
    ["a folder that is its own parent", [folder("a", "a")]],
    ["two folders inside each other", [folder("a", "b"), folder("b", "a")]],
    ["a longer cycle with a folder hanging below it", [folder("tail", "a"), folder("a", "c"), folder("b", "a"), folder("c", "b")]],
  ])("cuts %s, keeping every folder reachable", (_, folders) => {
    const tree = buildFolderTree(folders);
    const roots = tree.childrenOf.get(null) ?? [];
    expect(roots).toHaveLength(1);
    expect([roots[0].id, ...ids(descendantsOf(tree, roots[0].id))].sort()).toEqual(ids(folders).sort());
  });

  it("leaves the list it was given alone", () => {
    const orphan = folder("orphan", "gone");
    buildFolderTree([orphan]);
    expect(orphan.parent_id).toBe("gone");
  });
});

describe("walking the tree", () => {
  const tree = buildFolderTree(sample);

  it("pathTo goes from the top level down to the folder", () => {
    expect(ids(pathTo(tree, "week1"))).toEqual(["school", "math", "algebra", "week1"]);
    expect(ids(pathTo(tree, "work"))).toEqual(["work"]);
  });

  it.each([
    [null, 0],
    ["unknown", 0],
    ["school", 1],
    ["week1", 4],
  ])("depthOf(%s) is %i", (id, depth) => expect(depthOf(tree, id)).toBe(depth));

  it.each([
    ["unknown", 0],
    ["week1", 1],
    ["math", 3],
    ["school", 4],
  ])("heightOf(%s) is %i", (id, height) => expect(heightOf(tree, id)).toBe(height));

  it("descendantsOf lists everything below a folder, nearest first", () => {
    expect(ids(descendantsOf(tree, "school"))).toEqual(["art", "math", "algebra", "week1"]);
    expect(descendantsOf(tree, "work")).toEqual([]);
    expect(descendantsOf(tree, "unknown")).toEqual([]);
  });

  it("copes with a very deep chain", () => {
    const chain = Array.from({ length: 2_000 }, (_, i) => folder(`f${i}`, i === 0 ? null : `f${i - 1}`));
    const deep = buildFolderTree(chain);
    expect(depthOf(deep, "f1999")).toBe(2_000);
    expect(heightOf(deep, "f0")).toBe(2_000);
    expect(descendantsOf(deep, "f0")).toHaveLength(1_999);
  });
});

describe("blockedDestinations", () => {
  const tree = buildFolderTree(sample);
  const blocked = (of: FolderTree, id: string) => [...blockedDestinations(of, id)].sort();

  it("keeps a folder out of itself and everything below it", () => {
    expect(blocked(tree, "math")).toEqual(["algebra", "math", "week1"]);
    expect(blocked(tree, "work")).toEqual(["work"]);
    expect(blocked(tree, "unknown")).toEqual([]);
  });

  // l1 / l2 / ... / l10, plus a folder and one with a subfolder beside them.
  const chain = Array.from({ length: MAX_FOLDER_DEPTH }, (_, i) => folder(`l${i + 1}`, i === 0 ? null : `l${i}`));
  const deep = buildFolderTree([...chain, folder("single"), folder("pair"), folder("pair-child", "pair")]);

  it.each([
    ["single", ["l10", "single"]],
    ["pair", ["l10", "l9", "pair", "pair-child"]],
  ])("keeps %s out of folders too deep to take it", (id, expected) => {
    expect(blocked(deep, id)).toEqual([...expected].sort());
  });

  it("leaves the deepest folder every destination its level allows", () => {
    expect(blocked(deep, "l10")).toEqual(["l10"]);
  });
});

describe("listFolders", () => {
  it("lists each folder before its subfolders, in name order, with the way to it", () => {
    expect(listFolders(buildFolderTree(sample)).map(({ path }) => ids(path).join("/"))).toEqual([
      "school",
      "school/art",
      "school/math",
      "school/math/algebra",
      "school/math/algebra/week1",
      "work",
    ]);
    expect(listFolders(buildFolderTree([]))).toEqual([]);
  });
});

describe("folderOfRecording", () => {
  const tree = buildFolderTree(sample);
  const recordings = [{ id: "filed", folder_id: "math" }, { id: "home", folder_id: null }, { id: "stale", folder_id: "deleted" }];

  it.each([
    ["filed", "math"],
    ["home", null],
    ["stale", null],
    ["unknown", null],
  ])("of the %s recording is %s", (id, folderId) => expect(folderOfRecording(tree, recordings, id)).toBe(folderId));
});

describe("countContents", () => {
  const tree = buildFolderTree(sample);
  const counts = countContents(tree, [
    { folder_id: "week1" },
    { folder_id: "week1" },
    { folder_id: "math" },
    { folder_id: "work" },
    { folder_id: null },
    { folder_id: "unknown" },
    {},
  ]);

  it.each([
    ["school", { folders: 4, recordings: 3 }],
    ["math", { folders: 2, recordings: 3 }],
    ["week1", { folders: 0, recordings: 2 }],
    ["art", { folders: 0, recordings: 0 }],
    ["work", { folders: 0, recordings: 1 }],
  ])("counts everything under %s", (id, expected) => expect(counts.get(id)).toEqual(expected));

  it("has an entry for every folder and nothing else", () => {
    expect([...counts.keys()].sort()).toEqual(ids(sample).sort());
  });
});

describe("pathLabel", () => {
  it("names the way from Home to the folder", () => {
    const tree = buildFolderTree(sample);
    expect(pathLabel(pathTo(tree, "algebra"))).toBe("Home / school / math / algebra");
    expect(pathLabel(pathTo(tree, null))).toBe("Home");
  });
});

describe("describeContents", () => {
  it.each([
    [0, 0, "empty"],
    [1, 0, "1 folder"],
    [0, 1, "1 rec."],
    [2, 5, "2 folders · 5 rec."],
  ])("%i folders and %i recordings: %s", (folders, recordings, text) => {
    expect(describeContents({ folders, recordings })).toBe(text);
  });
});

describe("groupByFolder", () => {
  it("lists each folder's own recordings in the order given, with the rest under Home", () => {
    const groups = groupByFolder(buildFolderTree(sample), [
      { id: "1", folder_id: "math" },
      { id: "2", folder_id: null },
      { id: "3", folder_id: "algebra" },
      { id: "4", folder_id: "math" },
      { id: "5", folder_id: "deleted" },
    ]);
    expect(new Map([...groups].map(([folder, list]) => [folder, list.map((r) => r.id)]))).toEqual(
      new Map([
        ["math", ["1", "4"]],
        [null, ["2", "5"]],
        ["algebra", ["3"]],
      ]),
    );
  });
});
