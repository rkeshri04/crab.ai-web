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
