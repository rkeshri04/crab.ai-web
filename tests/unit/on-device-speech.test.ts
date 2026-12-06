import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECK_TIMEOUT_MS,
  declineDownload,
  downloadLanguagePack,
  onDeviceAvailability,
  shouldOfferDownload,
} from "@/lib/recording/onDeviceSpeech";

const available = vi.fn<(options: unknown) => Promise<string>>();
const install = vi.fn<(options: unknown) => Promise<boolean>>();
let stored: Map<string, string>;

beforeEach(() => {
  available.mockReset().mockResolvedValue("downloadable");
  install.mockReset().mockResolvedValue(true);
  stored = new Map();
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

describe("onDeviceAvailability", () => {
  it("asks about the language's own pack, on the device", async () => {
    expect(await onDeviceAvailability("de")).toBe("downloadable");
    expect(available).toHaveBeenCalledWith({ langs: ["de-DE"], processLocally: true });
  });

  it.each([{}, { SpeechRecognition: class {} }])("is unavailable where the browser has no on-device recognition", async (speech) => {
    vi.stubGlobal("window", speech);
    expect(await onDeviceAvailability("en")).toBe("unavailable");
  });

  it("is unavailable when the check fails", async () => {
    available.mockRejectedValue(new Error("not allowed"));
    expect(await onDeviceAvailability("en")).toBe("unavailable");
  });

  it("doesn't wait forever for an answer", async () => {
    vi.useFakeTimers();
    available.mockReturnValue(new Promise<string>(() => {}));
    const asked = onDeviceAvailability("en");
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    expect(await asked).toBe("unavailable");
  });
});

describe("offering the download", () => {
  it("is offered while the pack can be downloaded", async () => {
    expect(await shouldOfferDownload("en")).toBe(true);
  });

  it.each(["available", "downloading", "unavailable"])("isn't offered when the pack is %s", async (state) => {
    available.mockResolvedValue(state);
    expect(await shouldOfferDownload("en")).toBe(false);
  });

  it("isn't offered again for a language the user declined", async () => {
    declineDownload("en");
    expect(await shouldOfferDownload("en")).toBe(false);
    expect(await shouldOfferDownload("fr")).toBe(true);
  });

  it("still works when storage is blocked", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => declineDownload("en")).not.toThrow();
    expect(await shouldOfferDownload("en")).toBe(true);
  });

  it("starts the download at once, while still inside the click", () => {
    downloadLanguagePack("es");
    expect(install).toHaveBeenCalledWith({ langs: ["es-ES"], processLocally: true });
  });

  it("only warns when the download fails", async () => {
    install.mockRejectedValue(new Error("no space"));
    downloadLanguagePack("en");
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalled());
  });
});
