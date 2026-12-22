"use client";

import { ModePicker, ThemePicker } from "@/components/settings/ThemePicker";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { DEFAULT_THEME } from "@/lib/theme";
import { setMode, setTheme, useMode, useTheme } from "@/lib/theme-preference";

export function AppearanceSettings() {
  const mode = useMode();
  const theme = useTheme();
  return (
    <SettingsSection title="Appearance" className="space-y-8">
      <ModePicker value={mode} theme={theme ?? DEFAULT_THEME} onChange={setMode} />
      <ThemePicker value={theme} onChange={setTheme} />
    </SettingsSection>
  );
}
