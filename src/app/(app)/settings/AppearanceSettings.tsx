"use client";

import { ThemePicker } from "@/components/settings/ThemePicker";
import { Card } from "@/components/ui/card";
import { setTheme, useTheme } from "@/lib/theme-preference";

export function AppearanceSettings() {
  const theme = useTheme();
  return (
    <section aria-labelledby="appearance">
      <h2 id="appearance" className="mb-3 text-lg font-semibold text-foreground">
        Appearance
      </h2>
      <Card className="border-border bg-card p-4 md:p-6">
        <ThemePicker value={theme} onChange={setTheme} />
      </Card>
    </section>
  );
}
