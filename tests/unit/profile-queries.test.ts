import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const from = vi.fn(() => ({ select: () => ({ eq }) }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
const { loadProfile } = await import("@/server/queries");

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  maybeSingle.mockResolvedValue({ data: { full_name: "Ada", default_language: "ja" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("loadProfile", () => {
  it("reads the caller's name and default language", async () => {
    expect(await loadProfile()).toEqual({ fullName: "Ada", defaultLanguage: "ja" });
    expect(eq).toHaveBeenCalledExactlyOnceWith("id", "user");
  });

  it("reads a name that was never written as none", async () => {
    maybeSingle.mockResolvedValue({ data: { full_name: null, default_language: "ja" }, error: null });
    expect(await loadProfile()).toEqual({ fullName: "", defaultLanguage: "ja" });
  });

  it.each([
    ["the read fails", { data: null, error: { code: "42703" } }],
    ["there is no row", { data: null, error: null }],
  ])("falls back to English when %s", async (_, answer) => {
    maybeSingle.mockResolvedValue(answer);
    expect(await loadProfile()).toEqual({ fullName: "", defaultLanguage: "en" });
  });

  it("reads nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await loadProfile()).toEqual({ fullName: "", defaultLanguage: "en" });
    expect(from).not.toHaveBeenCalled();
  });
});
