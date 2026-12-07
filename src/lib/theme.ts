/**
 * Light, dark or whatever the system uses. Remembered in this browser, and shown
 * by the `dark` class on <html>.
 */

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_KEY = "crabai:theme";
export const SYSTEM_DARK = "(prefers-color-scheme: dark)";

export const parseTheme = (stored: string | null): Theme => THEMES.find((theme) => theme === stored) ?? "system";

export const isDark = (theme: Theme, systemDark: boolean) => theme === "dark" || (theme === "system" && systemDark);

/**
 * Run from <head>, before the first paint, so a dark page never flashes white.
 * It repeats parseTheme() and isDark(), as it can't import them.
 */
export const THEME_SCRIPT = `(function(){var t=null;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}document.documentElement.classList.toggle("dark",t==="dark"||(t!=="light"&&matchMedia("${SYSTEM_DARK}").matches))})()`;
