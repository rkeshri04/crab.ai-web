"use client";

import { useParams } from "next/navigation";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { RecordingSkeleton } from "@/components/loading/RecordingSkeleton";
import { RecordingDetailView } from "@/components/recordings/PastRecording/RecordingDetailView";
import { useUserData } from "@/context/UserDataContext";

const noop = () => {};

/**
 * Shown while the server reads a recording: the title and details the dashboard
 * already has, with the transcript and the assistant still to come, or a
 * skeleton of it all if the dashboard doesn't have this recording.
 */
export default function RecordingLoading() {
  const { id } = useParams<{ id: string }>();
  const { recordings } = useUserData();
  const recording = recordings.find((r) => r.id === id);
  if (!recording) return <RecordingSkeleton />;

  return (
    <RecordingDetailView
      recording={recording}
      breadcrumbs={<RecordingBreadcrumbs recordingId={id} />}
      transcript=""
      loading
      chatHistory={[]}
      aiLoading={false}
      aiError={null}
      chatInput=""
      setChatInput={noop}
      handleSend={noop}
    />
  );
}
