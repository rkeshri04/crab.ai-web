"use client";

import { useState } from "react";
import { RecordingDetailView } from "@/components/recordings/PastRecording/RecordingDetailView";
import { formatRecordingDate } from "@/lib/dashboard";
import { useIsClient } from "@/lib/use-is-client";
import type { ChatMessage } from "@/lib/validation";
import type { RecordingDetail } from "@/server/queries";

const CLIENT_TIMEOUT_MS = 65_000; // the server gives the worker 30 s

/** The recording detail screen, with the data the server read. */
export function RecordingDetailScreen({ recording, transcript, messages }: RecordingDetail) {
  const isClient = useIsClient();
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(messages);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Optimistic: the question shows at once, then the reply. The server reads the
  // transcript and history itself and saves the conversation.
  async function handleSend(message: string) {
    setAiLoading(true);
    setAiError(null);
    const newHistory: ChatMessage[] = [...chatHistory, { role: "user", message }];
    setChatHistory(newHistory);
    setChatInput("");
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordingId: recording.id, message }),
        signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
      });
      const body = (await res.json().catch(() => null)) as { response?: unknown; error?: unknown } | null;
      if (typeof body?.response === "string") {
        setChatHistory([...newHistory, { role: "assistant", message: body.response }]);
      }
      if (!res.ok || typeof body?.error === "string") {
        setAiError(typeof body?.error === "string" ? body.error : `AI service error: ${res.status}`);
      }
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      setAiError(timedOut ? "AI request timed out. Please try again." : e instanceof Error && e.message ? e.message : "AI error");
    } finally {
      setAiLoading(false);
    }
  }

  return (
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
  );
}
