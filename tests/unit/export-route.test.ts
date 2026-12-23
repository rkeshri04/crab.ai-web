import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const loadDashboard = vi.fn();
const loadChunks = vi.fn();
const loadMarks = vi.fn();
const summary = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/server/queries", () => ({ loadDashboard }));
vi.mock("@/server/chunks", () => ({ loadChunks, loadMarks }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: () => summary(id) }) }) }),
  }),
}));
const { GET } = await import("@/app/api/export/route");

const get = (query = "") => GET(new Request(`http://localhost/api/export${query}`));
const recording = (id: string, created_at: string) => ({
  id, title: `Lecture ${id}`, created_at, duration: 60, status: "ready", language: "en", folder_id: null, preview: "",
});

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  loadDashboard.mockResolvedValue({
    data: { folders: [], recordings: [recording("2", "2026-01-02T12:00:00Z"), recording("1", "2026-01-01T12:00:00Z")] },
    error: null,
  });
  loadChunks.mockImplementation(async (_: unknown, id: string) => ({ data: [{ transcript: `words of ${id}`, start_time: 0 }], error: null }));
  loadMarks.mockImplementation(async (_: unknown, id: string) => ({ data: id === "1" ? [5, 754] : [], error: null }));
  summary.mockImplementation(async (id: string) => ({ data: id === "1" ? { summary: "Short." } : null, error: null }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("GET /api/export", () => {
  it("refuses someone signed out without reading anything", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(loadDashboard).not.toHaveBeenCalled();
  });

  it("downloads every listed recording with its transcript and summary", async () => {
    const response = await get("?timeZone=Asia/Tokyo");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment; filename="crab-ai-export-\d{4}-\d{2}-\d{2}\.md"$/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const text = await response.text();
    expect(text).toContain("(Asia/Tokyo). 2 recordings.");
    expect(text.indexOf("## Lecture 1")).toBeLessThan(text.indexOf("## Lecture 2"));
    expect(text).toContain("### Summary\n\nShort.");
    expect(text).toContain("words of 2");
    expect(text.match(/### Summary/g)).toHaveLength(1);
    expect(text.match(/- Marked: .*/g)).toEqual(["- Marked: 0:05, 12:34"]);
  });

  it("downloads a file that says so when there is nothing to export", async () => {
    loadDashboard.mockResolvedValue({ data: { folders: [], recordings: [] }, error: null });
    const text = await (await get()).text();
    expect(text).toContain("You have no recordings to export.");
    expect(loadChunks).not.toHaveBeenCalled();
  });

  it("reports a list that can't be read", async () => {
    loadDashboard.mockResolvedValue({ data: null, error: "down" });
    const response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Couldn't export your data. Try again." });
  });

  it.each([
    ["transcript", () => loadChunks.mockResolvedValue({ data: null, error: { code: "57014" } })],
    ["marks", () => loadMarks.mockResolvedValue({ data: null, error: { code: "57014" } })],
    ["summary", () => summary.mockResolvedValue({ data: null, error: { code: "57014" } })],
  ])("breaks off the download when a %s can't be read", async (_, fail) => {
    fail();
    await expect((await get()).text()).rejects.toThrow("Export failed");
    expect(console.error).toHaveBeenCalledWith("Export failed", "1", "57014");
  });
});
