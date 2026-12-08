import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const maybeSingle = vi.fn();
const select = vi.fn(() => ({ maybeSingle }));
const eq = vi.fn(() => ({ select }));
const update = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ update }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
const { setDefaultLanguage, setDisplayName } = await import("@/server/actions/profile");
const { SIGNED_OUT } = await import("@/server/actions/result");

const NOT_SAVED = "Couldn't save your default language. Try again.";

beforeEach(() => {
  getCurrentUser.mockResolvedValue({ id: "user" });
  maybeSingle.mockResolvedValue({ data: { id: "user" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("setDefaultLanguage", () => {
  it("saves the language in the caller's own profile", async () => {
    expect(await setDefaultLanguage({ language: "ja" })).toEqual({ data: null });
    expect(from).toHaveBeenCalledExactlyOnceWith("profiles");
    expect(update).toHaveBeenCalledExactlyOnceWith({ default_language: "ja" });
    expect(eq).toHaveBeenCalledExactlyOnceWith("id", "user");
  });

  it("does nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await setDefaultLanguage({ language: "ja" })).toEqual({ error: SIGNED_OUT });
    expect(from).not.toHaveBeenCalled();
  });

  it.each([{ language: "it" }, { language: "" }, {}, null])("refuses %j without calling the database", async (input) => {
    expect(await setDefaultLanguage(input)).toEqual({ error: expect.any(String) });
    expect(from).not.toHaveBeenCalled();
  });

  it("says so when the database fails", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { code: "23514" } });
    expect(await setDefaultLanguage({ language: "ja" })).toEqual({ error: NOT_SAVED });
  });

  it("doesn't claim to have saved when there is no profile row", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await setDefaultLanguage({ language: "ja" })).toEqual({ error: NOT_SAVED });
  });
});

describe("setDisplayName", () => {
  const NAME_NOT_SAVED = "Couldn't save your name. Try again.";

  it("saves the trimmed name in the caller's own profile", async () => {
    expect(await setDisplayName({ name: "  Ada Lovelace " })).toEqual({ data: { fullName: "Ada Lovelace" } });
    expect(from).toHaveBeenCalledExactlyOnceWith("profiles");
    expect(update).toHaveBeenCalledExactlyOnceWith({ full_name: "Ada Lovelace" });
    expect(eq).toHaveBeenCalledExactlyOnceWith("id", "user");
  });

  it.each(["", "   "])("clears the name with %j", async (name) => {
    expect(await setDisplayName({ name })).toEqual({ data: { fullName: "" } });
    expect(update).toHaveBeenCalledExactlyOnceWith({ full_name: "" });
  });

  it("allows 100 characters, not counting spaces around them", async () => {
    expect(await setDisplayName({ name: ` ${"a".repeat(100)} ` })).toEqual({ data: { fullName: "a".repeat(100) } });
  });

  it("does nothing when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await setDisplayName({ name: "Ada" })).toEqual({ error: SIGNED_OUT });
    expect(from).not.toHaveBeenCalled();
  });

  it("says why a longer name is refused, without calling the database", async () => {
    expect(await setDisplayName({ name: "a".repeat(101) })).toEqual({ error: "Display name must be at most 100 characters." });
    expect(from).not.toHaveBeenCalled();
  });

  it.each([{ name: null }, { name: 1 }, {}, null])("refuses %j without calling the database", async (input) => {
    expect(await setDisplayName(input)).toEqual({ error: expect.any(String) });
    expect(from).not.toHaveBeenCalled();
  });

  it.each([
    ["the database fails", { data: null, error: { code: "23514" } }],
    ["there is no profile row", { data: null, error: null }],
  ])("doesn't claim to have saved when %s", async (_, answer) => {
    maybeSingle.mockResolvedValue(answer);
    expect(await setDisplayName({ name: "Ada" })).toEqual({ error: NAME_NOT_SAVED });
  });
});
