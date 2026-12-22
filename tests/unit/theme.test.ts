import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  isDark,
  MODE_KEY,
  MODES,
  parseMode,
  parseTheme,
  SIGNED_IN_ATTRIBUTE,
  SYSTEM_DARK,
  THEME_KEY,
  THEME_SCRIPT,
  themeAttribute,
  THEMES,
} from "@/lib/theme";

describe("parseMode and parseTheme", () => {
  it("fall back to the system's mode and Crab when nothing usable is stored", () => {
    expect([null, "sepia", "dark"].map(parseMode)).toEqual(["system", "system", "dark"]);
    expect([null, "sepia", "rose-pine"].map(parseTheme)).toEqual(["crab", "crab", "rose-pine"]);
  });
});

describe("THEME_SCRIPT", () => {
  interface Browser {
    mode?: string | null;
    theme?: string | null;
    systemDark?: boolean;
    signedIn?: boolean;
    blocked?: boolean;
  }

  /** Runs the script against a stand-in browser and returns what it put on <html>. */
  function run({ mode = null, theme = null, systemDark = false, signedIn = true, blocked = false }: Browser) {
    const page: { dark?: boolean; theme?: string } = {};
    const document = {
      documentElement: {
        hasAttribute: (name: string) => name === SIGNED_IN_ATTRIBUTE && signedIn,
        setAttribute: (name: string, value: string) => {
          if (name === "data-theme") page.theme = value;
        },
        classList: { toggle: (_: string, on: boolean) => (page.dark = on) },
      },
    };
    const localStorage = {
      getItem: (key: string) => {
        if (blocked) throw new Error("blocked");
        return key === MODE_KEY ? mode : key === THEME_KEY ? theme : null;
      },
    };
    const matchMedia = (query: string) => ({ matches: query === SYSTEM_DARK && systemDark });
    new Function("document", "localStorage", "matchMedia", THEME_SCRIPT)(document, localStorage, matchMedia);
    return page;
  }

  it("decides as the helpers do", () => {
    for (const mode of [null, "sepia", ...MODES]) {
      for (const theme of [null, "sepia", ...THEMES]) {
        for (const systemDark of [true, false]) {
          expect(run({ mode, theme, systemDark }), `${mode} ${theme} ${systemDark}`).toEqual({
            dark: isDark(parseMode(mode), systemDark),
            theme: themeAttribute(parseTheme(theme)),
          });
        }
      }
    }
  });

  it.each([
    ["nobody is signed in", { signedIn: false }],
    ["storage is blocked", { blocked: true }],
  ])("uses the defaults when %s", (_, browser) => {
    for (const systemDark of [true, false]) {
      const page = run({ mode: systemDark ? "light" : "dark", theme: "catppuccin", systemDark, ...browser });
      expect(page).toEqual({ dark: isDark(DEFAULT_MODE, systemDark), theme: themeAttribute(DEFAULT_THEME) });
    }
  });
});
