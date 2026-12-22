"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { assistantPlaceholder, RecordingDetailView, transcriptPlaceholder } from "@/components/recordings/PastRecording/RecordingDetailView";
import type { RecordingTab } from "@/components/recordings/PastRecording/RecordingTabs";
import { TranscriptContent } from "@/components/recordings/PastRecording/TranscriptContent";
import { useLayoutPreference } from "@/context/LayoutPreferenceContext";
import { useUserData } from "@/context/UserDataContext";
import { useIsClient } from "@/hooks/use-is-client";
import { formatRecordingDate } from "@/lib/dashboard";
import type { RecordingDetail } from "@/server/queries";
import { RecordingChat } from "./RecordingChat";

function Transcript({ text }: { text: Promise<string> }) {
  return <TranscriptContent transcript={use(text)} loading={false} />;
}

/** The recording detail screen, with the data the server read and is still reading. */
export function RecordingDetailScreen({ recording, transcript, messages }: RecordingDetail) {
  const isClient = useIsClient();
  const { recordings } = useUserData();
  const known = recordings.some((r) => r.id === recording.id);
  const [tab, setTab] = useState<RecordingTab>("transcript");
  const [unread, setUnread] = useState(false);
  const assistant = useRef<HTMLDivElement>(null);

  const { panelOpen } = useLayoutPreference().layout;

  // Asked of the page itself: what shows the assistant depends on the room there is.
  const hidden = () => !!assistant.current && getComputedStyle(assistant.current).visibility === "hidden";
  const onAnswer = () => {
    if (hidden()) setUnread(true);
  };

  // The answer is seen once the assistant is: by its tab, by opening the panel,
  // or by a wider window. The observer reports at once, and again when the
  // assistant changes size, as it does between tabs and panel.
  useEffect(() => {
    const element = assistant.current;
    if (!unread || !element) return;
    const observer = new ResizeObserver(() => {
      if (getComputedStyle(element).visibility !== "hidden") setUnread(false);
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
        assistantRef={assistant}
        transcript={
          <Suspense fallback={transcriptPlaceholder}>
            <Transcript text={transcript} />
          </Suspense>
        }
        assistant={
          <Suspense fallback={assistantPlaceholder}>
            <RecordingChat recordingId={recording.id} messages={messages} onAnswer={onAnswer} />
          </Suspense>
        }
      />
    </>
  );
}
