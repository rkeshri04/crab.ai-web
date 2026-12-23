/**
 * How the app looks: a mode (light, dark or whatever the system uses) and a theme (its colours).
 * Both are remembered in this browser and shown on <html>, by the `dark` class and `data-theme`.
 *
 * They belong to signed-in users. Signed out, the app is always Crab in the system's mode.
 */

export const MODES = ["light", "dark", "system"] as const;
export type Mode = (typeof MODES)[number];

/** Each has a light and a dark half: Crab's are in globals.css, the others' in themes.css. */
export const THEMES = ["crab", "quiet", "catppuccin", "rose-pine", "tokyo-night"] as const;
export type Theme = (typeof THEMES)[number];

export const DEFAULT_MODE: Mode = "system";
export const DEFAULT_THEME: Theme = "crab";

/** Named before there were themes; renaming it would lose what people have chosen. */
export const MODE_KEY = "crabai:theme";
export const THEME_KEY = "crabai:color-theme";
export const SYSTEM_DARK = "(prefers-color-scheme: dark)";
/** On <html> when the server rendered the page for a signed-in user. */
export const SIGNED_IN_ATTRIBUTE = "data-signed-in";

export const parseMode = (stored: string | null): Mode => MODES.find((mode) => mode === stored) ?? DEFAULT_MODE;
export const parseTheme = (stored: string | null): Theme => THEMES.find((theme) => theme === stored) ?? DEFAULT_THEME;

export const isDark = (mode: Mode, systemDark: boolean) => mode === "dark" || (mode === "system" && systemDark);

/** The value of `data-theme`. Crab has none, as its colours are the ones every page starts from. */
export const themeAttribute = (theme: Theme) => (theme === DEFAULT_THEME ? undefined : theme);

/**
 * Run from <head>, before the first paint, so a page never flashes in other colours.
 * It repeats parseMode(), parseTheme(), isDark() and themeAttribute(), as it can't import them.
 */
export const THEME_SCRIPT = `(function(){var h=document.documentElement,m=null,t=null;if(h.hasAttribute("${SIGNED_IN_ATTRIBUTE}"))try{m=localStorage.getItem("${MODE_KEY}");t=localStorage.getItem("${THEME_KEY}")}catch(e){}h.classList.toggle("dark",m==="dark"||(m!=="light"&&matchMedia("${SYSTEM_DARK}").matches));if(${JSON.stringify(THEMES.filter(themeAttribute))}.indexOf(t)>=0)h.setAttribute("data-theme",t)})()`;
