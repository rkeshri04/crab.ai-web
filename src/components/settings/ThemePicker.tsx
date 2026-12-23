import { useId, type ReactNode } from "react";
import { themeAttribute, type Mode, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "crab", label: "Crab" },
  { value: "quiet", label: "Quiet" },
  { value: "catppuccin", label: "Catppuccin" },
  { value: "rose-pine", label: "Rosé Pine" },
  { value: "tokyo-night", label: "Tokyo Night" },
];

/** A small drawing of the app. Its class and `data-theme` give it those colours, whatever the page uses. */
function Preview({ mode, theme }: { mode: "light" | "dark"; theme: Theme }) {
  return (
    <div data-theme={themeAttribute(theme)} className={cn(mode, "flex h-full w-full bg-background")}>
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

/** The left half in light, the right half in dark. */
function SplitPreview({ theme }: { theme: Theme }) {
  return (
    <>
      <Preview mode="light" theme={theme} />
      <div className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
        <Preview mode="dark" theme={theme} />
      </div>
    </>
  );
}

interface PreviewRadiosProps<T extends string> {
  title: string;
  description: string;
  options: { value: T; label: string }[];
  /** Nothing is checked until it is known. */
  value: T | null;
  onChange: (value: T) => void;
  /** Classes of the grid: how many fit beside each other. */
  className: string;
  preview: (value: T) => ReactNode;
}

/** Radio buttons drawn as previews. */
function PreviewRadios<T extends string>({ title, description, options, value, onChange, className, preview }: PreviewRadiosProps<T>) {
  const id = useId();
  return (
    <fieldset aria-describedby={`${id}-description`}>
      <legend className="font-medium text-foreground">{title}</legend>
      <p id={`${id}-description`} className="mt-1 text-sm text-muted-foreground">
        {description}
      </p>
      <div className={cn("mt-4 grid gap-3 sm:gap-4", className)}>
        {options.map((option) => (
          <label key={option.value} className="cursor-pointer">
            <input
              type="radio"
              name={id}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <div
              aria-hidden
              className="relative aspect-[8/5] overflow-hidden rounded-lg border border-border ring-offset-2 ring-offset-card peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
            >
              {preview(option.value)}
            </div>
            <span className="mt-2 block text-center text-sm text-muted-foreground peer-checked:font-medium peer-checked:text-foreground">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ModePickerProps {
  value: Mode | null;
  /** The theme its previews are drawn in. */
  theme: Theme;
  onChange: (mode: Mode) => void;
}

/** Light, dark or system. */
export function ModePicker({ value, theme, onChange }: ModePickerProps) {
  return (
    <PreviewRadios
      title="Mode"
      description="System follows your device."
      options={MODE_OPTIONS}
      value={value}
      onChange={onChange}
      className="max-w-xl grid-cols-3"
      preview={(mode) => (mode === "system" ? <SplitPreview theme={theme} /> : <Preview mode={mode} theme={theme} />)}
    />
  );
}

/** The app's colours, each drawn in light and dark. */
export function ThemePicker({ value, onChange }: { value: Theme | null; onChange: (theme: Theme) => void }) {
  return (
    <PreviewRadios
      title="Theme"
      description="Each works in light and dark. Saved in this browser until you sign out."
      options={THEME_OPTIONS}
      value={value}
      onChange={onChange}
      className="max-w-3xl grid-cols-2 sm:grid-cols-5"
      preview={(theme) => <SplitPreview theme={theme} />}
    />
  );
}
