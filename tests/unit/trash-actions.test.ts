import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const rpc = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
const { deleteForever, emptyTrash, restoreFromTrash, trashFolder, trashRecording } = await import("@/server/actions/trash");
const { FOLDER_GONE, RECORDING_GONE } = await import("@/server/actions/folder-errors");
const { SIGNED_OUT } = await import("@/server/actions/result");

const id = "a1000000-0000-4000-8000-000000000001";
const ENTRY_GONE = "That item is no longer in Trash.";

const actions = [
  { name: "trashFolder", run: () => trashFolder({ folderId: id }), call: ["trash_folder", { p_folder_id: id }], gone: FOLDER_GONE },
  { name: "trashRecording", run: () => trashRecording({ recordingId: id }), call: ["trash_recording", { p_recording_id: id }], gone: RECORDING_GONE },
  { name: "restoreFromTrash", run: () => restoreFromTrash({ entryId: id }), call: ["restore_from_trash", { p_id: id }], gone: ENTRY_GONE },
  { name: "deleteForever", run: () => deleteForever({ entryId: id }), call: ["delete_forever", { p_id: id }], gone: ENTRY_GONE },
];

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  rpc.mockResolvedValue({ data: { folder_id: null, name: "Week 1" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe.each(actions)("$name", ({ run, call, gone }) => {
  it("calls its database function", async () => {
    expect((await run()).error).toBeUndefined();
    expect(rpc).toHaveBeenCalledExactlyOnceWith(...call);
  });

  it("does nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await run()).toEqual({ error: SIGNED_OUT });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says what is no longer there", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0002" } });
    expect(await run()).toEqual({ error: gone });
  });
});

describe("Trash actions", () => {
  it("refuse bad input without calling the database", async () => {
    for (const action of [trashFolder, trashRecording, restoreFromTrash, deleteForever]) {
      expect((await action({})).error).toBeDefined();
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("explain that a live recording can't be deleted", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "CF003" } });
    expect((await trashFolder({ folderId: id })).error).toMatch(/still in progress/);
  });

  it("return where a restored item landed and its name", async () => {
    rpc.mockResolvedValue({ data: { folder_id: id, name: "Week 1 (2)" }, error: null });
    expect(await restoreFromTrash({ entryId: id })).toEqual({ data: { folderId: id, name: "Week 1 (2)" } });
  });

  it("don't trust an unexpected restore result", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    expect(await restoreFromTrash({ entryId: id })).toEqual({ error: "Couldn't restore it. Try again." });
  });

  it("return the recordings that were deleted for good", async () => {
    rpc.mockResolvedValue({ data: [id], error: null });
    expect(await deleteForever({ entryId: id })).toEqual({ data: { recordingIds: [id] } });
    expect(await emptyTrash()).toEqual({ data: { recordingIds: [id] } });
  });

  it("don't report a finished deletion as failed when its result is unexpected", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await deleteForever({ entryId: id })).toEqual({ data: { recordingIds: [] } });
    expect(console.error).toHaveBeenCalled();
  });

  it("empty the Trash, only when signed in", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await emptyTrash()).toEqual({ data: { recordingIds: [] } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("empty_trash");
    getCurrentUser.mockResolvedValue(null);
    expect(await emptyTrash()).toEqual({ error: SIGNED_OUT });
    expect(rpc).toHaveBeenCalledOnce();
  });
});
