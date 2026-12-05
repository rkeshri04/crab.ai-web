import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { FOLDER_GONE, folderWriteFailed } = await import("@/server/actions/folder-errors");

describe("folderWriteFailed", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  it.each([
    ["23505", "A folder with that name already exists here."],
    ["CF001", "A folder can't be moved into itself."],
    ["CF002", "Folders can't be nested more than 10 levels deep."],
    ["CF003", "A recording is still in progress. Stop it, or try again in a few minutes."],
    ["P0002", FOLDER_GONE],
    ["42501", FOLDER_GONE],
    ["23503", FOLDER_GONE],
  ])("explains %s", (code, message) => {
    expect(folderWriteFailed("moveFolder", { code }, "Try again.")).toEqual({ error: message });
  });

  it.each([{ code: "XX000" }, { code: "" }, {}])("falls back for %j, without passing database text on", (error) => {
    const databaseError = { ...error, message: "internal detail" };
    expect(folderWriteFailed("moveFolder", databaseError, "Try again.")).toEqual({ error: "Try again." });
  });
});
