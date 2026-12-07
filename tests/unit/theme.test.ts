import { describe, expect, it } from "vitest";
import { isDark, parseTheme, SYSTEM_DARK, THEME_KEY, THEME_SCRIPT, THEMES } from "@/lib/theme";

describe("parseTheme", () => {
  it("follows the system when nothing usable is stored", () => {
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("sepia")).toBe("system");
    expect(parseTheme("dark")).toBe("dark");
  });
});

describe("THEME_SCRIPT", () => {
  /** Runs the script against a stand-in browser and says whether it turned the page dark. */
  function run(stored: string | null | "blocked", systemDark: boolean) {
    let dark: boolean | undefined;
    const document = { documentElement: { classList: { toggle: (_: string, on: boolean) => (dark = on) } } };
    const localStorage = {
      getItem: (key: string) => {
        if (stored === "blocked") throw new Error("blocked");
        return key === THEME_KEY ? stored : null;
      },
    };
    const matchMedia = (query: string) => ({ matches: query === SYSTEM_DARK && systemDark });
    new Function("document", "localStorage", "matchMedia", THEME_SCRIPT)(document, localStorage, matchMedia);
    return dark;
  }

  it("decides as isDark() does", () => {
    for (const stored of [null, "blocked", "sepia", ...THEMES]) {
      for (const systemDark of [true, false]) {
        expect(run(stored, systemDark), `${stored} ${systemDark}`).toBe(isDark(parseTheme(stored), systemDark));
      }
    }
  });
});
