import { useColorScheme } from "react-native";

export type Colors = { background: string; border: string; muted: string; active: string };

/** What the site reports with `<NativeAppState>`. */
export type AppState = { signedIn: boolean; fullScreen: boolean; dark: boolean; colors: Colors };

export function parseAppState(data: unknown): AppState | null {
  const state = data as AppState | null;
  const { signedIn, fullScreen, dark, colors } = state ?? {};
  if ([signedIn, fullScreen, dark].some((value) => typeof value !== "boolean")) return null;
  const isColor = (value: unknown) => typeof value === "string" && /^rgba?\([\d., /%]+\)$/.test(value);
  return colors && [colors.background, colors.border, colors.muted, colors.active].every(isColor) ? (state as AppState) : null;
}

/** The Crab theme's colours, until the site has reported its own. */
export function useDefaultTheme() {
  const dark = useColorScheme() === "dark";
  const colors: Colors = dark
    ? { background: "#101215", border: "#2a2d33", muted: "#8b8f98", active: "#839bfa" }
    : { background: "#f0f2f6", border: "#d5d9e2", muted: "#626b7f", active: "#3f5fd0" };
  return { dark, colors };
}
