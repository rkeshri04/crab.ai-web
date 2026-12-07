"use client";

import { SettingsSection } from "@/components/settings/SettingsSection";
import { ThemePicker } from "@/components/settings/ThemePicker";
import { setTheme, useTheme } from "@/lib/theme-preference";

export function AppearanceSettings() {
  const theme = useTheme();
  return (
    <SettingsSection title="Appearance">
      <ThemePicker value={theme} onChange={setTheme} />
    </SettingsSection>
  );
}
