import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const rpc = vi.fn();
const scanRecording = vi.fn();
const query = {
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  eq: vi.fn(),
  neq: vi.fn(),
  or: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
};
const from = vi.fn(() => query);

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/server/planner-scan", () => ({ scanRecording }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from }) }));
const actions = await import("@/server/actions/planner");
const { FOLDER_GONE } = await import("@/server/actions/folder-errors");
const { SIGNED_OUT } = await import("@/server/actions/result");

const id = "a1000000-0000-4000-8000-000000000001";
const folderId = "c3000000-0000-4000-8000-000000000003";
const fields = { type: "exam", title: "  Midterm  ", dueDate: "2026-01-16", dueTime: "09:00", notes: "", folderId };
const stored = { type: "exam", title: "Midterm", due_date: "2026-01-16", due_time: "09:00", notes: null };
const GONE = "That item is no longer in your Planner.";

/** The row the action looks up first, then the one its write returns. */
const finds = (recording_id: string | null) =>
  query.maybeSingle.mockResolvedValueOnce({ data: { recording_id }, error: null }).mockResolvedValue({ data: { id }, error: null });

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  rpc.mockResolvedValue({ data: null, error: null });
  scanRecording.mockResolvedValue(null);
  for (const method of [query.insert, query.update, query.delete, query.eq, query.neq, query.select]) method.mockReturnValue(query);
  from.mockReturnValue(query);
  query.single.mockResolvedValue({ data: { id }, error: null });
  query.maybeSingle.mockResolvedValue({ data: { id }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe.each([
  ["addPlannerItem", () => actions.addPlannerItem(fields)],
  ["editPlannerItem", () => actions.editPlannerItem({ ...fields, itemId: id })],
  ["reviewPlannerItem", () => actions.reviewPlannerItem({ itemId: id, status: "confirmed" })],
  ["setPlannerItemDone", () => actions.setPlannerItemDone({ itemId: id, done: true })],
  ["deletePlannerItem", () => actions.deletePlannerItem({ itemId: id })],
  ["resolvePlannerProposal", () => actions.resolvePlannerProposal({ itemId: id, accept: true })],
  ["checkLecture", () => actions.checkLecture({ recordingId: id, timeZone: "Asia/Tokyo" })],
  ["findPlannerMatches", () => actions.findPlannerMatches({ suggestions: [{ type: "exam", title: "Midterm", dueDate: null, folderId }] })],
])("%s", (name, run) => {
  const untouched = () => {
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(scanRecording).not.toHaveBeenCalled();
  };

  it("does nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await run()).toEqual({ error: SIGNED_OUT });
    untouched();
  });

  it("refuses bad input", async () => {
    expect((await actions[name as keyof typeof actions]({})).error).toBeDefined();
    untouched();
  });
});

describe("Planner actions", () => {
  it("add an item as the user", async () => {
    expect(await actions.addPlannerItem(fields)).toEqual({ data: { id } });
    expect(query.insert).toHaveBeenCalledExactlyOnceWith({ ...stored, user_id: "user", folder_id: folderId });
  });

  it("say when the chosen folder is gone", async () => {
    query.single.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await actions.addPlannerItem(fields)).toEqual({ error: FOLDER_GONE });
  });

  it("never log what a database error quotes", async () => {
    query.single.mockResolvedValue({ data: null, error: { code: "23514", details: "Failing row contains (Midterm)" } });
    await actions.addPlannerItem(fields);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Midterm");
  });

  it("save the course of an added item", async () => {
    finds(null);
    expect(await actions.editPlannerItem({ ...fields, itemId: id })).toEqual({ data: null });
    expect(query.update).toHaveBeenCalledExactlyOnceWith({ ...stored, folder_id: folderId });
  });

  it("leave a found item's course to its lecture", async () => {
    finds("r1");
    await actions.editPlannerItem({ ...fields, itemId: id });
    expect(query.update).toHaveBeenCalledExactlyOnceWith(stored);
  });

  it("save done with the other fields, and only if it was changed", async () => {
    for (const done of [true, false, undefined]) {
      finds("r1");
      await actions.editPlannerItem({ ...fields, itemId: id, done });
    }
    expect(query.update.mock.calls).toEqual([[{ ...stored, done_at: expect.any(String) }], [{ ...stored, done_at: null }], [stored]]);
    expect(query.update.mock.calls[2][0]).not.toHaveProperty("done_at");
  });

  it("confirm or dismiss only a suggestion", async () => {
    await actions.reviewPlannerItem({ itemId: id, status: "dismissed" });
    expect(query.update).toHaveBeenCalledExactlyOnceWith({ status: "dismissed" });
    expect(query.eq).toHaveBeenCalledWith("status", "suggested");
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await actions.reviewPlannerItem({ itemId: id, status: "confirmed" })).error).toMatch(/no longer waiting/);
  });

  it("mark done and not done", async () => {
    await actions.setPlannerItemDone({ itemId: id, done: true });
    await actions.setPlannerItemDone({ itemId: id, done: false });
    expect(query.update.mock.calls).toEqual([[{ done_at: expect.any(String) }], [{ done_at: null }]]);
  });

  it("delete an added item", async () => {
    finds(null);
    expect(await actions.deletePlannerItem({ itemId: id })).toEqual({ data: null });
    expect(query.delete).toHaveBeenCalledOnce();
    expect(query.update).not.toHaveBeenCalled();
  });

  it("keep a found item as dismissed, so it isn't suggested again", async () => {
    finds("r1");
    expect(await actions.deletePlannerItem({ itemId: id })).toEqual({ data: null });
    expect(query.update).toHaveBeenCalledExactlyOnceWith({ status: "dismissed" });
    expect(query.delete).not.toHaveBeenCalled();
  });

  it("say when the item is gone", async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await actions.editPlannerItem({ ...fields, itemId: id })).toEqual({ error: GONE });
    expect(await actions.deletePlannerItem({ itemId: id })).toEqual({ error: GONE });
    expect(await actions.setPlannerItemDone({ itemId: id, done: true })).toEqual({ error: GONE });
    expect(query.delete).not.toHaveBeenCalled();
  });

  it("answer a proposal through its database function", async () => {
    expect(await actions.resolvePlannerProposal({ itemId: id, accept: false })).toEqual({ data: null });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("resolve_planner_proposal", { p_item_id: id, p_accept: false });
    rpc.mockResolvedValue({ data: null, error: { code: "P0002" } });
    expect((await actions.resolvePlannerProposal({ itemId: id, accept: true })).error).toMatch(/no longer there/);
  });

  it("check one lecture and pass on why it couldn't", async () => {
    expect(await actions.checkLecture({ recordingId: id, timeZone: "Asia/Tokyo" })).toEqual({ data: null });
    expect(scanRecording).toHaveBeenCalledExactlyOnceWith(expect.anything(), "user", id, "Asia/Tokyo");
    scanRecording.mockResolvedValue({ error: "Used up." });
    expect(await actions.checkLecture({ recordingId: id, timeZone: "Asia/Tokyo" })).toEqual({ error: "Used up." });
  });
});

describe("findPlannerMatches", () => {
  const wanted = (over: object = {}) => ({ type: "exam", title: "Midterm", dueDate: "2026-01-16", folderId, ...over });
  const row = (over: object = {}) => ({
    id,
    type: "exam",
    title: "Mid-term",
    due_date: "2026-01-16",
    due_time: null,
    date_words: null,
    notes: null,
    status: "confirmed",
    done_at: null,
    folder_id: folderId,
    recording_id: null,
    quote: null,
    proposed: null,
    recordings: null,
    ...over,
  });
  const rows = (...data: object[]) => query.or.mockResolvedValue({ data, error: null });

  it("reads the caller's items of those days and says which each suggestion is", async () => {
    rows(row());
    expect(await actions.findPlannerMatches({ suggestions: [wanted(), wanted({ type: "quiz", dueDate: null })] })).toEqual({
      data: [{ itemId: id, title: "Mid-term" }, null],
    });
    expect(query.eq).toHaveBeenCalledWith("user_id", "user");
    expect(query.neq).toHaveBeenCalledWith("status", "dismissed");
    expect(query.or).toHaveBeenCalledWith("due_date.in.(2026-01-16),due_date.is.null");
    expect(query.insert).not.toHaveBeenCalled();
    expect(query.update).not.toHaveBeenCalled();
  });

  it("leaves out a suggestion hidden with its lecture in Trash", async () => {
    const lecture = { title: "Gone", folder_id: folderId, created_at: "2026-01-01T00:00:00Z", deleted_at: "2026-01-02T00:00:00Z" };
    rows(row({ status: "suggested", recording_id: "gone", recordings: lecture }));
    expect(await actions.findPlannerMatches({ suggestions: [wanted()] })).toEqual({ data: [null] });
  });

  it("returns a failed read without logging its details", async () => {
    query.or.mockResolvedValue({ data: null, error: { code: "XX000", message: "Midterm" } });
    expect(await actions.findPlannerMatches({ suggestions: [wanted()] })).toEqual({ error: "Couldn't check your Planner." });
    expect(console.error).toHaveBeenCalledWith("findPlannerMatches failed", "XX000");
  });

  it("refuses a date that isn't one, which would reach the filter", async () => {
    expect((await actions.findPlannerMatches({ suggestions: [wanted({ dueDate: "2026-01-16),id.neq.(x" })] })).error).toBeDefined();
    expect(from).not.toHaveBeenCalled();
  });
});
