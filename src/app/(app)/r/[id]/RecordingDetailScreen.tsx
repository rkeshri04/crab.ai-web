"use client";

import { useRouter } from "next/navigation";
import { Suspense, use, useCallback, useEffect, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { assistantPlaceholder, RecordingDetailView, transcriptPlaceholder } from "@/components/recordings/PastRecording/RecordingDetailView";
import type { RecordingTab } from "@/components/recordings/PastRecording/RecordingTabs";
import { TranscriptContent, type TranscriptHandle } from "@/components/recordings/PastRecording/TranscriptContent";
import { useLayoutPreference } from "@/context/LayoutPreferenceContext";
import { MomentsContext } from "@/context/MomentsContext";
import { useUserData } from "@/context/UserDataContext";
import { useIsClient } from "@/hooks/use-is-client";
import { formatRecordingDate } from "@/lib/dashboard";
import { localMarkStore } from "@/lib/recording/indexedDb";
import { removeMark } from "@/server/actions/recordings";
import type { RecordingDetail } from "@/server/queries";
import { RecordingChat } from "./RecordingChat";

const REMOVE_FAILED = "Couldn't remove the mark. Try again.";

interface TranscriptProps {
  ref: Ref<TranscriptHandle>;
  recordingId: string;
  paragraphs: RecordingDetail["transcript"];
  marks: RecordingDetail["marks"];
}

/** The transcript with its marked moments, which can be removed. */
function Transcript({ ref, recordingId, paragraphs, marks }: TranscriptProps) {
  const router = useRouter();
  const saved = use(marks);
  // Gone from view at once, and back again if the server refuses.
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function remove(atSeconds: number) {
    setError(null);
    setRemoved((current) => new Set(current).add(atSeconds));
    // The action itself rejects only when the server can't be reached.
    const result = await removeMark({ recordingId, atSeconds }).catch(() => ({ error: REMOVE_FAILED }));
    if (result.error !== undefined) {
      setRemoved((current) => new Set([...current].filter((mark) => mark !== atSeconds)));
      setError(result.error);
      return;
    }
    // A copy still waiting to be uploaded from this device would bring the mark back.
    await localMarkStore(recordingId)
      .remove([atSeconds])
      .catch((e: unknown) => console.warn("Couldn't remove the mark from this device.", e));
    // Drops the pages kept for Back, which still have the mark.
    router.refresh();
  }

  return (
    <TranscriptContent
      ref={ref}
      paragraphs={use(paragraphs)}
      loading={false}
      marks={saved.filter((mark) => !removed.has(mark))}
      onRemoveMark={(atSeconds) => void remove(atSeconds)}
      markError={error}
    />
  );
}

/**
 * Asked of the page itself: what shows the assistant depends on the room there is.
 * A panel sliding out is still visible but no longer takes the pointer, and counts as gone.
 */
function inView(assistant: HTMLElement) {
  const { visibility, pointerEvents } = getComputedStyle(assistant);
  return visibility !== "hidden" && pointerEvents !== "none";
}

interface RecordingDetailScreenProps extends RecordingDetail {
  /** The moment to open at, in seconds into the recording. */
  startAt: number | null;
}

/** The recording detail screen, with the data the server read and is still reading. */
export function RecordingDetailScreen({ recording, transcript, marks, messages, startAt }: RecordingDetailScreenProps) {
  const isClient = useIsClient();
  const { recordings } = useUserData();
  const known = recordings.some((r) => r.id === recording.id);
  const [tab, setTab] = useState<RecordingTab>("transcript");
  const [unread, setUnread] = useState(false);
  const [thinking, setThinking] = useState(false);
  const assistant = useRef<HTMLDivElement>(null);

  const transcriptView = useRef<TranscriptHandle>(null);
  /** The time to go to once the transcript is there. */
  const pending = useRef(startAt !== null && startAt <= recording.seconds ? startAt : null);
  /** Where the last paragraph starts: undefined while the transcript is read, null if there is none or it failed. */
  const [lastStart, setLastStart] = useState<number | null>();

  useEffect(() => {
    let current = true;
    const know = (start: number | null) => current && setLastStart(start);
    // Not .catch(): from the server, this is React's own kind of promise, whose then() returns nothing.
    void transcript.then(
      (paragraphs) => know(paragraphs.at(-1)?.startTime ?? null),
      () => know(null),
    );
    return () => void (current = false);
  }, [transcript]);

  const attachTranscript = useCallback((view: TranscriptHandle | null) => {
    transcriptView.current = view;
    if (!view || pending.current === null) return;
    view.goTo(pending.current);
    pending.current = null;
  }, []);

  function goTo(atSeconds: number) {
    // Rendered at once, because nothing hidden can take the focus.
    flushSync(() => setTab("transcript"));
    if (transcriptView.current) transcriptView.current.goTo(atSeconds);
    else pending.current = atSeconds;
  }

  // A recording still in progress has no length yet, but may have text.
  const moments = lastStart === null ? null : { endSeconds: Math.max(recording.seconds, lastStart ?? 0), goTo };

  const { panelOpen } = useLayoutPreference().layout;

  const onAnswer = () => {
    setThinking(false);
    if (assistant.current && !inView(assistant.current)) setUnread(true);
  };

  // The answer is seen once the assistant is: by its tab, by opening the panel,
  // or by a wider window. The observer reports at once, and again when the
  // assistant changes size, as it does between tabs and panel.
  useEffect(() => {
    const element = assistant.current;
    if (!unread || !element) return;
    const observer = new ResizeObserver(() => {
      if (inView(element)) setUnread(false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [unread, tab, panelOpen]);

  return (
    <>
      {/* Otherwise they are in the layout. */}
      {!known && <RecordingBreadcrumbs recordingId={recording.id} />}
      <RecordingDetailView
        recording={{ ...recording, ...formatRecordingDate(recording.createdAt, isClient) }}
        tab={tab}
        onTabChange={setTab}
        unread={unread}
        thinking={thinking}
        assistantRef={assistant}
        transcript={
          <Suspense fallback={transcriptPlaceholder}>
            <Transcript ref={attachTranscript} recordingId={recording.id} paragraphs={transcript} marks={marks} />
          </Suspense>
        }
        assistant={
          <Suspense fallback={assistantPlaceholder}>
            <MomentsContext.Provider value={moments}>
              <RecordingChat recordingId={recording.id} messages={messages} onAsk={() => setThinking(true)} onAnswer={onAnswer} />
            </MomentsContext.Provider>
          </Suspense>
        }
      />
    </>
  );
}
