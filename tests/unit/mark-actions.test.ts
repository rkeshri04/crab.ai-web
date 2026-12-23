import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MARKS_PER_REQUEST, MAX_RECORDING_SECONDS } from "@/lib/validation";

const getCurrentUser = vi.fn();
const upsert = vi.fn();
/** The delete chain: each `eq` is recorded, and awaiting it gives the database's answer. */
const filters: [string, unknown][] = [];
let deleteError: object | null = null;
const deletion = {
  eq: (column: string, value: unknown) => {
    filters.push([column, value]);
    return deletion;
  },
  then: (resolve: (result: { error: object | null }) => void) => resolve({ error: deleteError }),
};
const from = vi.fn(() => ({ upsert, delete: () => deletion }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
const { addMarks, removeMark } = await import("@/server/actions/recordings");

const RECORDING = "d4000000-0000-4000-8000-000000000004";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: "a1000000-0000-4000-8000-000000000001" });
  upsert.mockResolvedValue({ error: null });
  filters.length = 0;
  deleteError = null;
});

describe("addMarks", () => {
  it("inserts the marks, leaving those already there", async () => {
    expect(await addMarks({ recordingId: RECORDING, marks: [0, MAX_RECORDING_SECONDS] })).toEqual({ data: null });
    expect(from).toHaveBeenCalledWith("recording_marks");
    expect(upsert).toHaveBeenCalledWith(
      [
        { recording_id: RECORDING, at_seconds: 0 },
        { recording_id: RECORDING, at_seconds: MAX_RECORDING_SECONDS },
      ],
      { onConflict: "recording_id,at_seconds", ignoreDuplicates: true },
    );
  });

  it.each([
    ["no marks", []],
    ["a time before the start", [-1]],
    ["a time past a day", [MAX_RECORDING_SECONDS + 1]],
    ["a fraction of a second", [1.5]],
    ["too many at once", Array.from({ length: MAX_MARKS_PER_REQUEST + 1 }, (_, i) => i)],
  ])("refuses %s", async (_, marks) => {
    expect((await addMarks({ recordingId: RECORDING, marks })).error).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("needs a signed-in user", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await addMarks({ recordingId: RECORDING, marks: [1] })).error).toContain("signed out");
    expect(from).not.toHaveBeenCalled();
  });

  it("says when the recording isn't there for the user, and hides other database errors", async () => {
    upsert.mockResolvedValueOnce({ error: { code: "42501", message: "row-level security" } });
    expect((await addMarks({ recordingId: RECORDING, marks: [1] })).error).toContain("no longer exists");
    upsert.mockResolvedValueOnce({ error: { code: "08006", message: "secret detail" } });
    expect(await addMarks({ recordingId: RECORDING, marks: [1] })).toEqual({ error: "Couldn't save your marks." });
  });
});

describe("removeMark", () => {
  it("deletes that one mark, also if it is gone already", async () => {
    expect(await removeMark({ recordingId: RECORDING, atSeconds: 12 })).toEqual({ data: null });
    expect(filters).toEqual([
      ["recording_id", RECORDING],
      ["at_seconds", 12],
    ]);
  });

  it("returns a message when it can't", async () => {
    deleteError = { code: "08006" };
    expect((await removeMark({ recordingId: RECORDING, atSeconds: 12 })).error).toContain("Couldn't remove the mark");
  });

  it("checks the user and the input", async () => {
    expect((await removeMark({ recordingId: "x", atSeconds: 12 })).error).toBeTruthy();
    getCurrentUser.mockResolvedValue(null);
    expect((await removeMark({ recordingId: RECORDING, atSeconds: 12 })).error).toContain("signed out");
    expect(from).not.toHaveBeenCalled();
  });
});
