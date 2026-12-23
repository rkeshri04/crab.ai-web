import { defineShell } from "@nextshell/native/config";

const url = process.env.EXPO_PUBLIC_WEB_URL;
if (!url) throw new Error("Set EXPO_PUBLIC_WEB_URL to the address of the Crab.ai site.");

export default defineShell({
  name: "Crab.ai",
  url,
  // Each icon must also exist as a ".fill" symbol, for the selected tab.
  tabs: [
    { title: "Home", path: "/", icon: "house" },
    { title: "Planner", path: "/planner", icon: "list.bullet.clipboard" },
    { title: "Chat", path: "/chat", icon: "message" },
    { title: "Settings", path: "/settings", icon: "gearshape" },
  ],
  // The site has its own titles and back buttons. Only a sheet needs a header, to close it.
  header: false,
  rules: [
    { path: "/terms", open: "sheet", header: true },
    { path: "/privacy", open: "sheet", header: true },
  ],
  // The page colours of the Crab theme, from the site's globals.css.
  background: { light: "#f0f2f6", dark: "#101215" },
});
