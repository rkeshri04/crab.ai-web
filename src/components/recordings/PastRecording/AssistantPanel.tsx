import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useLayoutPreference } from "@/context/LayoutPreferenceContext";
import { clampWidth, panelLimits } from "@/lib/layout-preference";
import { cn } from "@/lib/utils";
import { panelId, tabId, type RecordingTab } from "./RecordingTabs";
import { ThinkingDots } from "./ThinkingDots";

/** The page area, whose width limits the panel's (see the route's layout). */
const areaOf = (element: Element | null) => element?.closest<HTMLElement>("[data-recording-area]") ?? null;

interface AssistantPanelProps {
  /** The part a narrow page shows. */
  tab: RecordingTab;
  unread?: boolean;
  /** A question is being answered. */
  thinking?: boolean;
  /** On a loading screen, where a choice would be lost. */
  disabled?: boolean;
  panelRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

/**
 * The assistant's place on a recording's page: a tab when the page is narrow,
 * and with 45rem a panel on the right edge of the page area, opened by the round
 * button in its corner. It is one element either way, so what is in it survives
 * a change of layout.
 */
export function AssistantPanel({ tab, unread, thinking, disabled, panelRef, children }: AssistantPanelProps) {
  const { layout, updateLayout } = useLayoutPreference();
  const { panelOpen, panelWidth } = layout;
  const root = useRef<HTMLDivElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Set only by the buttons: a panel that is open or closed on arrival is simply there, without sliding.
  const [sliding, setSliding] = useState<"in" | "out" | null>(null);
  const [areaWidth, setAreaWidth] = useState<number>();

  // The screen asks this element whether the assistant is in view.
  useImperativeHandle(panelRef, () => root.current!, []);

  useEffect(() => {
    const area = areaOf(root.current);
    if (!area) return;
    const observer = new ResizeObserver(() => setAreaWidth(area.clientWidth));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  // Until the area is measured, CSS alone keeps the panel within it.
  const limits = areaWidth === undefined ? { min: panelLimits(0).min, max: panelWidth } : panelLimits(areaWidth);
  const showWidth = (width: number) => areaOf(root.current)?.style.setProperty("--panel-width", `${width}px`);

  const open = () => {
    // Rendered at once, because nothing hidden can take the focus.
    flushSync(() => {
      setSliding("in");
      updateLayout({ panelOpen: true });
    });
    const textBox = root.current?.querySelector<HTMLElement>("textarea:enabled");
    (textBox ?? closeButton.current)?.focus({ preventScroll: true });
  };

  const close = () => {
    flushSync(() => {
      // Without motion there is no animation, whose end is what would hide the panel again.
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setSliding("out");
      updateLayout({ panelOpen: false });
    });
    openButton.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    // In a tab there is no panel, and so no close button, to speak of.
    if (!panelOpen || !closeButton.current?.getClientRects().length) return;
    event.preventDefault();
    close();
  };

  return (
    <>
      <div
        ref={root}
        id={panelId("assistant")}
        role="tabpanel"
        aria-labelledby={tabId("assistant")}
        onKeyDown={onKeyDown}
        onAnimationEnd={(event) => event.target === event.currentTarget && setSliding(null)}
        className={cn(
          // Narrow, it shares one grid cell with the transcript.
          "col-start-1 row-start-3 flex min-h-0 min-w-0 flex-col",
          // Hidden takes opacity too: a child that transitions all its properties, as buttons do,
          // holds on to the visibility it inherited for a moment, but can't show through this.
          tab !== "assistant" && "invisible opacity-0",
          "wide-page:absolute wide-page:inset-y-0 wide-page:right-0 wide-page:z-10 wide-page:w-[var(--panel)] wide-page:border-l wide-page:border-border wide-page:bg-card",
          // A closing panel stays in view until it has slid out.
          panelOpen || sliding === "out" ? "wide-page:visible wide-page:opacity-100" : "wide-page:invisible wide-page:opacity-0",
          // The duration would also apply to its visibility, which then starts out hidden and can't take the focus.
          sliding && "wide-page:transition-none",
          sliding === "in" && "wide-page:motion-safe:animate-in wide-page:motion-safe:slide-in-from-right wide-page:duration-200",
          sliding === "out" &&
            "wide-page:pointer-events-none wide-page:animate-out wide-page:slide-out-to-right wide-page:duration-200 wide-page:fill-mode-forwards",
        )}
      >
        <ResizeHandle
          label="Resize AI assistant"
          controls={panelId("assistant")}
          grows="left"
          value={clampWidth(panelWidth, limits)}
          {...limits}
          onResize={showWidth}
          onCommit={(width) => {
            showWidth(width);
            updateLayout({ panelWidth: width });
          }}
          onCancel={() => showWidth(panelWidth)}
          disabled={disabled}
          className="absolute inset-y-0 -left-2 z-10 hidden wide-page:flex"
        />
        {/* The tab already says what this is. */}
        <div className="hidden items-center justify-between gap-2 border-b border-border py-3 pl-6 pr-3 wide-page:flex">
          <h2 className="truncate text-lg font-semibold text-foreground">AI Assistant</h2>
          <Button ref={closeButton} variant="ghost" size="icon" className="h-8 w-8 shrink-0 transition-colors" aria-label="Close AI assistant" title="Close" onClick={close} disabled={disabled}>
            <X aria-hidden />
          </Button>
        </div>
        {children}
      </div>
      <Button
        ref={openButton}
        size="icon"
        aria-label={`Open AI assistant${thinking ? ", thinking" : unread ? ", new answer" : ""}`}
        aria-controls={panelId("assistant")}
        aria-expanded={false}
        title="Open AI assistant"
        onClick={open}
        disabled={disabled}
        className={cn("absolute bottom-6 right-6 z-10 hidden h-14 w-14 rounded-full [&_svg]:size-6", !panelOpen && "wide-page:inline-flex", sliding === "out" && "animate-in fade-in")}
      >
        {thinking ? <ThinkingDots className="gap-1" dotClassName="h-2 w-2" /> : <MessageCircle aria-hidden />}
        {unread && <span aria-hidden data-unread className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-background bg-destructive" />}
      </Button>
    </>
  );
}
