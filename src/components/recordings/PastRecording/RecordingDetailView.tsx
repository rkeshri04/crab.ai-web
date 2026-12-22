import type { ReactNode, Ref } from "react";
import { RecordingMeta } from "./RecordingMeta";
import { panelId, RecordingTabs, tabId, type RecordingTab } from "./RecordingTabs";
import { TranscriptContent } from "./TranscriptContent";
import { AIAssistant } from "./AIAssistant";
import { cn } from "@/lib/utils";

interface Details {
  title: string;
  language: string;
  date: string;
  time: string;
  duration: string;
}

interface RecordingFrameProps {
  /** The title and details, above the transcript. */
  meta: ReactNode;
  transcript: ReactNode;
  assistant: ReactNode;
  /** The part a narrow page shows. */
  tab: RecordingTab;
  /** Without it the tabs are held back, as on a loading screen. */
  onTabChange?: (tab: RecordingTab) => void;
  unread?: boolean;
  assistantRef?: Ref<HTMLDivElement>;
}

/**
 * Where the parts of a recording's page go, shared with its loading screens so
 * that nothing moves. Its container is the route's layout.
 *
 * With 48rem, the transcript card and the assistant are side by side. With less,
 * the two are tabs that fill what is left of the screen, so only the part shown
 * scrolls. Both stay laid out and one is made invisible, which keeps its scroll
 * position, draft and measurements.
 */
export function RecordingFrame({ meta, transcript, assistant, tab, onTabChange, unread, assistantRef }: RecordingFrameProps) {
  // Narrow, the panels share one grid cell.
  const panel = (name: RecordingTab) =>
    cn("col-start-1 row-start-3 flex min-h-0 min-w-0 flex-col wide-page:visible", tab !== name && "invisible");

  return (
    // Size containment keeps the content from stretching the page: the frame takes the height left, but not less than 16rem.
    <div className="grid min-h-64 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] [contain:size] wide-page:flex wide-page:min-h-0 wide-page:flex-none wide-page:flex-row wide-page:gap-8 wide-page:[contain:none]">
      {/* The card beside the assistant; narrow, its parts are laid out in the grid. */}
      <div className="bg-card contents wide-page:flex wide-page:min-w-0 wide-page:flex-1 wide-page:flex-col wide-page:rounded-xl wide-page:border wide-page:border-border wide-page:shadow-sm wide-page:min-h-[calc(90vh-2.25rem)] wide-page:max-h-[calc(90vh-2.25rem)]">
        {meta}
        <RecordingTabs
          value={tab}
          onChange={onTabChange ?? (() => {})}
          disabled={!onTabChange}
          unread={unread}
          className="mb-2 wide-page:hidden"
        />
        <div
          id={panelId("transcript")}
          role="tabpanel"
          aria-labelledby={tabId("transcript")}
          className={cn(panel("transcript"), "rounded-xl bg-card wide-page:flex-1 wide-page:rounded-none wide-page:bg-transparent")}
        >
          {transcript}
        </div>
      </div>
      <div
        ref={assistantRef}
        id={panelId("assistant")}
        role="tabpanel"
        aria-labelledby={tabId("assistant")}
        className={cn(panel("assistant"), "wide-page:w-[350px] wide-page:flex-shrink-0")}
      >
        {assistant}
      </div>
      <p role="status" className="sr-only">
        {unread ? "New answer in the Assistant tab" : ""}
      </p>
    </div>
  );
}

type RecordingDetailViewProps = Omit<RecordingFrameProps, "meta"> & { recording: Details };

/** The recording detail screen: its details, transcript and AI assistant. */
export function RecordingDetailView({ recording, ...frame }: RecordingDetailViewProps) {
  return (
    <RecordingFrame
      {...frame}
      meta={
        <RecordingMeta
          title={recording.title}
          language={recording.language}
          date={recording.date}
          time={recording.time}
          duration={recording.duration}
        />
      }
    />
  );
}

const noop = () => {};

/** The two parts while they are being read. */
export const transcriptPlaceholder = <TranscriptContent transcript="" loading />;
export const assistantPlaceholder = (
  <AIAssistant loading chatHistory={[]} aiLoading={false} aiError={null} chatInput="" setChatInput={noop} handleSend={noop} />
);
