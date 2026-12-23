import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ThinkingDots } from "./ThinkingDots";

export type RecordingTab = "transcript" | "assistant";

const TABS = [
  { tab: "transcript", label: "Transcript" },
  { tab: "assistant", label: "Assistant" },
] as const;

export const tabId = (tab: RecordingTab) => `recording-tab-${tab}`;
export const panelId = (tab: RecordingTab) => `recording-panel-${tab}`;

interface RecordingTabsProps {
  value: RecordingTab;
  onChange: (tab: RecordingTab) => void;
  /** An answer arrived while the Assistant tab wasn't shown. */
  unread?: boolean;
  /** A question is being answered. Shown only while the Assistant tab isn't. */
  thinking?: boolean;
  /** On a loading screen, where a choice would be lost. */
  disabled?: boolean;
  className?: string;
}

/** Which part of a recording a narrow page shows. */
export function RecordingTabs({ value, onChange, unread, thinking, disabled, className }: RecordingTabsProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -TABS.length, End: TABS.length }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const from = TABS.findIndex(({ tab }) => tab === value);
    // Arrows wrap round; Home and End go to the ends.
    const to = Math.abs(step) === 1 ? (from + step + TABS.length) % TABS.length : step < 0 ? 0 : TABS.length - 1;
    onChange(TABS[to].tab);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[to].focus();
  };

  return (
    <div role="tablist" aria-label="Recording" onKeyDown={onKeyDown} className={cn("flex rounded-lg border border-input bg-background p-0.5", className)}>
      {TABS.map(({ tab, label }) => (
        <Button
          key={tab}
          id={tabId(tab)}
          role="tab"
          aria-selected={value === tab}
          aria-controls={panelId(tab)}
          // One stop in the tab order; the arrows move between the two.
          tabIndex={value === tab ? 0 : -1}
          variant="ghost"
          size="sm"
          className={cn("h-[34px] flex-1", value === tab && "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary")}
          disabled={disabled}
          onClick={() => onChange(tab)}
        >
          {label}
          {tab === "assistant" && thinking && value !== tab && (
            <>
              <ThinkingDots className="ml-2 gap-0.5 text-primary" dotClassName="h-1.5 w-1.5" />
              <span className="sr-only">, thinking</span>
            </>
          )}
          {tab === "assistant" && unread && (
            <>
              <span aria-hidden data-unread className="ml-1.5 h-2 w-2 rounded-full bg-primary" />
              <span className="sr-only">, new answer</span>
            </>
          )}
        </Button>
      ))}
    </div>
  );
}
