"use client";

import { broadcast, useNative } from "@nextshell/web";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

const COLORS = { background: "--background", border: "--border", muted: "--muted-foreground", active: "--primary-text" };

/** The theme's colours as `rgb()`, which React Native can read. */
function readColors() {
  const probe = document.createElement("span");
  document.body.append(probe);
  const colors = Object.fromEntries(
    Object.entries(COLORS).map(([name, token]) => {
      probe.style.color = `hsl(var(${token}))`;
      return [name, getComputedStyle(probe).color];
    }),
  );
  probe.remove();
  return colors;
}

/** Tells the iOS app what its tab bar and status bar depend on: who is there, which page, and the theme's colours. */
export function NativeAppState({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const native = useNative();
  const fullScreen = pathname === "/recording";

  useEffect(() => {
    if (!native) return;
    const root = document.documentElement;
    const tell = () => broadcast("app-state", { signedIn, fullScreen, dark: root.classList.contains("dark"), colors: readColors() });
    tell();
    const themeChanges = new MutationObserver(tell);
    themeChanges.observe(root, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => themeChanges.disconnect();
  }, [native, signedIn, fullScreen]);

  return null;
}
