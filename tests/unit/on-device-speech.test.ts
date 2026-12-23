import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECK_TIMEOUT_MS,
  declineDownload,
  downloadLanguagePack,
  downloadToOffer,
  findLanguagePack,
} from "@/lib/recording/onDeviceSpeech";

const available = vi.fn<(options: unknown) => Promise<string>>();
const install = vi.fn<(options: unknown) => Promise<boolean>>();
let stored: Map<string, string>;

beforeEach(() => {
  available.mockReset().mockResolvedValue("downloadable");
  install.mockReset().mockResolvedValue(true);
  stored = new Map();
  vi.stubGlobal("navigator", { languages: [] });
  vi.stubGlobal("window", { webkitSpeechRecognition: { available, install } });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Answers each region's check separately. */
const packs = (states: Record<string, string>) =>
  available.mockImplementation(async (options) => states[(options as { langs: string[] }).langs[0]] ?? "unavailable");

describe("findLanguagePack", () => {
  it("asks about the language's own pack, on the device", async () => {
    expect(await findLanguagePack("de")).toEqual({ locale: "de-DE", availability: "downloadable" });
    expect(available.mock.calls).toEqual([[{ langs: ["de-DE"], processLocally: true }]]);
  });

  it("checks the regional and the default pack together", () => {
    vi.stubGlobal("navigator", { languages: ["en-IN"] });
    available.mockReturnValue(new Promise<string>(() => {}));
    void findLanguagePack("en");
    expect(available.mock.calls).toEqual([
      [{ langs: ["en-IN"], processLocally: true }],
      [{ langs: ["en-US"], processLocally: true }],
    ]);
  });

  it.each([
    ["available", "available", "en-IN"],
    ["downloadable", "available", "en-US"],
    ["unavailable", "available", "en-US"],
    ["downloadable", "downloadable", "en-IN"],
    ["unavailable", "downloadable", "en-US"],
    ["downloading", "downloadable", "en-IN"],
    ["downloadable", "downloading", "en-US"],
  ])("picks between a regional pack that is %s and a default one that is %s", async (regional, fallback, locale) => {
    vi.stubGlobal("navigator", { languages: ["en-IN"] });
    packs({ "en-IN": regional, "en-US": fallback });
    expect((await findLanguagePack("en")).locale).toBe(locale);
  });

  it.each([{}, { SpeechRecognition: class {} }])("is unavailable where the browser has no on-device recognition", async (speech) => {
    vi.stubGlobal("window", speech);
    expect((await findLanguagePack("en")).availability).toBe("unavailable");
  });

  it("is unavailable when the check fails", async () => {
    available.mockRejectedValue(new Error("not allowed"));
    expect((await findLanguagePack("en")).availability).toBe("unavailable");
  });

  it("doesn't wait forever for an answer", async () => {
    vi.useFakeTimers();
    available.mockReturnValue(new Promise<string>(() => {}));
    const asked = findLanguagePack("en");
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    expect((await asked).availability).toBe("unavailable");
  });
});

describe("offering the download", () => {
  it("is offered while the pack can be downloaded", async () => {
    expect(await downloadToOffer("en")).toBe("en-US");
  });

  it("offers the user's own region", async () => {
    vi.stubGlobal("navigator", { languages: ["en-IN"] });
    expect(await downloadToOffer("en")).toBe("en-IN");
  });

  it.each(["available", "downloading", "unavailable"])("isn't offered when the pack is %s", async (state) => {
    available.mockResolvedValue(state);
    expect(await downloadToOffer("en")).toBeNull();
  });

  it("isn't offered again for a language the user declined, whatever the region", async () => {
    declineDownload("en");
    vi.stubGlobal("navigator", { languages: ["en-IN"] });
    expect(await downloadToOffer("en")).toBeNull();
    expect(await downloadToOffer("fr")).toBe("fr-FR");
  });

  it("still works when storage is blocked", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => declineDownload("en")).not.toThrow();
    expect(await downloadToOffer("en")).toBe("en-US");
  });

  it("starts the download at once, while still inside the click", () => {
    downloadLanguagePack("es-MX");
    expect(install).toHaveBeenCalledWith({ langs: ["es-MX"], processLocally: true });
  });

  it("only warns when the download fails", async () => {
    install.mockRejectedValue(new Error("no space"));
    downloadLanguagePack("en-US");
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalled());
  });
});
