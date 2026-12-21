"use client";

import { useState } from "react";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { RecordingDetailView } from "@/components/recordings/PastRecording/RecordingDetailView";
import { useUserData } from "@/context/UserDataContext";
import { useIsClient } from "@/hooks/use-is-client";
import { formatRecordingDate } from "@/lib/dashboard";
import { AI_STREAM_ERROR_MARKER, type ChatMessage } from "@/lib/validation";
import type { RecordingDetail } from "@/server/queries";

const IDLE_TIMEOUT_MS = 150_000;

/** The recording detail screen, with the data the server read. */
export function RecordingDetailScreen({ recording, transcript, messages }: RecordingDetail) {
  const isClient = useIsClient();
  const { recordings } = useUserData();
  const known = recordings.some((r) => r.id === recording.id);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(messages);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Optimistic: the question shows at once, then the reply. The server reads the
  // transcript and history itself and saves the conversation.
  async function handleSend(message: string, action?: "summarize") {
    setAiLoading(true);
    setAiError(null);
    const newHistory: ChatMessage[] = [...chatHistory, { role: "user", message }];
    setChatHistory(newHistory);
    setChatInput("");
    const controller = new AbortController();
    let idle: ReturnType<typeof setTimeout> | undefined;
    const resetIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), IDLE_TIMEOUT_MS);
    };
    try {
      resetIdle();
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordingId: recording.id, message, action }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        setAiError(typeof body?.error === "string" ? body.error : `AI service error: ${res.status}`);
        return;
      }

      // The answer streams in: show it growing. The stream may end with a marker
      // and an error message (for example, the conversation couldn't be saved).
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let received = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        resetIdle();
        received += decoder.decode(value, { stream: true });
        const [text] = received.split(AI_STREAM_ERROR_MARKER);
        setChatHistory([...newHistory, { role: "assistant", message: text }]);
      }
      received += decoder.decode();
      const [text, error] = received.split(AI_STREAM_ERROR_MARKER);
      setChatHistory([...newHistory, { role: "assistant", message: text }]);
      if (error) setAiError(error);
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      setAiError(timedOut ? "AI request timed out. Please try again." : e instanceof Error && e.message ? e.message : "AI error");
    } finally {
      clearTimeout(idle);
      setAiLoading(false);
    }
  }

  return (
    <>
      {/* Otherwise they are in the layout. */}
      {!known && <RecordingBreadcrumbs recordingId={recording.id} />}
      <RecordingDetailView
        recording={{ ...recording, ...formatRecordingDate(recording.createdAt, isClient) }}
        transcript={transcript}
        loading={false}
        chatHistory={chatHistory}
        aiLoading={aiLoading}
        aiError={aiError}
        chatInput={chatInput}
        setChatInput={setChatInput}
        handleSend={handleSend}
      />
    </>
  );
}
