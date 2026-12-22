import { useSyncExternalStore } from "react";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  isDark,
  MODE_KEY,
  parseMode,
  parseTheme,
  SIGNED_IN_ATTRIBUTE,
  SYSTEM_DARK,
  THEME_KEY,
  themeAttribute,
  type Mode,
  type Theme,
} from "@/lib/theme";

type Key = typeof MODE_KEY | typeof THEME_KEY;

const listeners = new Set<() => void>();
/** What was chosen on this page, so the picker still works where storage is blocked. */
const chosen = new Map<Key, string>();

function read(key: Key): string | null {
  const here = chosen.get(key);
  if (here !== undefined) return here;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const readMode = () => parseMode(read(MODE_KEY));
const readTheme = () => parseTheme(read(THEME_KEY));

/** Puts the right colours on the page: the user's own, or the defaults when nobody is signed in. */
export function applyTheme() {
  const html = document.documentElement;
  const signedIn = html.hasAttribute(SIGNED_IN_ATTRIBUTE);
  html.classList.toggle("dark", isDark(signedIn ? readMode() : DEFAULT_MODE, window.matchMedia(SYSTEM_DARK).matches));

  const attribute = themeAttribute(signedIn ? readTheme() : DEFAULT_THEME);
  if (attribute) html.setAttribute("data-theme", attribute);
  else html.removeAttribute("data-theme");
}

function changed() {
  applyTheme();
  listeners.forEach((listener) => listener());
}

function choose(key: Key, value: string) {
  chosen.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered, which only matters on the next visit.
  }
  changed();
}

export const setMode = (mode: Mode) => choose(MODE_KEY, mode);
export const setTheme = (theme: Theme) => choose(THEME_KEY, theme);

/** After signing out, so that whoever signs in next on this browser starts from the defaults. */
export function forgetTheme() {
  chosen.clear();
  try {
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem(THEME_KEY);
  } catch {
    // Storage is blocked, so nothing was remembered.
  }
  changed();
}

/** Keeps the page right when the system changes its colours, or another tab changes the mode or theme. */
export function followTheme() {
  const system = window.matchMedia(SYSTEM_DARK);
  const stored = (event: StorageEvent) => {
    // The key is null when all of the storage was cleared.
    if (event.key !== null && event.key !== MODE_KEY && event.key !== THEME_KEY) return;
    if (event.key === null) chosen.clear();
    else chosen.delete(event.key);
    changed();
  };
  system.addEventListener("change", applyTheme);
  window.addEventListener("storage", stored);
  return () => {
    system.removeEventListener("change", applyTheme);
    window.removeEventListener("storage", stored);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The chosen mode, or null on the server, which can't know it. */
export const useMode = () => useSyncExternalStore(subscribe, readMode, () => null);
/** The chosen theme, or null on the server, which can't know it. */
export const useTheme = () => useSyncExternalStore(subscribe, readTheme, () => null);
