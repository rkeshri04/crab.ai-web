import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { theme: Theme; label: string }[] = [
  { theme: "light", label: "Light" },
  { theme: "dark", label: "Dark" },
  { theme: "system", label: "System" },
];

/** A small drawing of the app. The `light` or `dark` class gives it that theme's colours, whatever the page uses. */
function Preview({ theme }: { theme: "light" | "dark" }) {
  return (
    <div className={cn(theme, "flex h-full w-full bg-background")}>
      <div className="flex w-1/3 flex-col gap-1.5 border-r border-sidebar-border bg-sidebar p-2">
        <div className="h-1.5 w-3/4 rounded-full bg-primary" />
        <div className="h-1.5 w-full rounded-full bg-muted-foreground/30" />
        <div className="h-1.5 w-2/3 rounded-full bg-muted-foreground/30" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2">
        <div className="h-2 w-1/2 rounded-full bg-foreground/70" />
        <div className="mt-1 flex-1 rounded border border-border bg-card" />
      </div>
    </div>
  );
}

/** Light, dark or system, as radio buttons drawn as previews. Nothing is checked until `value` is known. */
export function ThemePicker({ value, onChange }: { value: Theme | null; onChange: (theme: Theme) => void }) {
  return (
    <fieldset>
      <legend className="font-medium text-foreground">Theme</legend>
      <p className="mt-1 text-sm text-muted-foreground">System follows your device. Saved in this browser.</p>
      <div className="mt-4 grid max-w-xl grid-cols-3 gap-3 sm:gap-4">
        {OPTIONS.map(({ theme, label }) => (
          <label key={theme} className="cursor-pointer">
            <input
              type="radio"
              name="theme"
              value={theme}
              checked={value === theme}
              onChange={() => onChange(theme)}
              className="peer sr-only"
            />
            <div
              aria-hidden
              className="relative aspect-[8/5] overflow-hidden rounded-lg border border-border ring-offset-2 ring-offset-card peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
            >
              {theme === "system" ? (
                <>
                  <Preview theme="light" />
                  {/* The right half in dark. */}
                  <div className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
                    <Preview theme="dark" />
                  </div>
                </>
              ) : (
                <Preview theme={theme} />
              )}
            </div>
            <span className="mt-2 block text-center text-sm text-muted-foreground peer-checked:font-medium peer-checked:text-foreground">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
