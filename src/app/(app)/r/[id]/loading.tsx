"use client";

import { useParams } from "next/navigation";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { RecordingDetailView } from "@/components/recordings/PastRecording/RecordingDetailView";
import { useUserData } from "@/context/UserDataContext";

const noop = () => {};

/**
 * Shown the moment a recording is clicked, while the server reads it: the
 * title and details the dashboard already has, with "Loading transcript...".
 */
export default function RecordingLoading() {
  const { id } = useParams<{ id: string }>();
  const { recordings } = useUserData();
  const recording = recordings.find((r) => r.id === id);
  if (!recording) return null;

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
