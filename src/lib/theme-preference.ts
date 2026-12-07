import { useSyncExternalStore } from "react";
import { isDark, parseTheme, SYSTEM_DARK, THEME_KEY, type Theme } from "@/lib/theme";

const listeners = new Set<() => void>();
/** What was chosen on this page, so the picker still works where storage is blocked. */
let chosen: Theme | null = null;

function read(): Theme {
  if (chosen) return chosen;
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "system";
  }
}

function apply() {
  document.documentElement.classList.toggle("dark", isDark(read(), window.matchMedia(SYSTEM_DARK).matches));
}

export function setTheme(theme: Theme) {
  chosen = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Not remembered, which only matters on the next visit.
  }
  apply();
  listeners.forEach((listener) => listener());
}

/** Keeps the page right when the system changes its colours, or another tab changes the theme. */
export function followTheme() {
  const system = window.matchMedia(SYSTEM_DARK);
  const stored = (event: StorageEvent) => {
    if (event.key !== THEME_KEY) return;
    chosen = null;
    apply();
    listeners.forEach((listener) => listener());
  };
  system.addEventListener("change", apply);
  window.addEventListener("storage", stored);
  return () => {
    system.removeEventListener("change", apply);
    window.removeEventListener("storage", stored);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The chosen theme, or null on the server, which can't know it. */
export const useTheme = () => useSyncExternalStore(subscribe, read, () => null);
