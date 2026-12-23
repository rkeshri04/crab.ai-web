"use client";

import { use, useState } from "react";
import { AIAssistant } from "@/components/recordings/PastRecording/AIAssistant";
import { reloadConversation } from "@/server/actions/recordings";
import { AI_STREAM_ERROR_MARKER, type ChatMessage } from "@/lib/validation";

const IDLE_TIMEOUT_MS = 150_000;
const LOAD_FAILED = "Couldn't load your conversation.";

interface RecordingChatProps {
  recordingId: string;
  /** The saved conversation, null if it couldn't be read; suspends until that is known. */
  messages: Promise<ChatMessage[] | null>;
  /** A question has been sent. */
  onAsk: () => void;
  /** It has been answered, or has failed. */
  onAnswer: () => void;
}

/** The assistant of one recording, holding its conversation, draft and the answer being written. */
export function RecordingChat({ recordingId, messages, onAsk, onAnswer }: RecordingChatProps) {
  const saved = use(messages);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState(saved);
  const [loadError, setLoadError] = useState(saved ? null : LOAD_FAILED);
  const [reloading, setReloading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function reload() {
    setReloading(true);
    // The action itself rejects only when the server can't be reached.
    const { data, error } = await reloadConversation(recordingId).catch(() => ({ data: undefined, error: LOAD_FAILED }));
    if (data) setChatHistory(data);
    setLoadError(error ?? null);
    setReloading(false);
  }

  // Optimistic: the question shows at once, then the reply. The server reads the
  // transcript and history itself and saves the conversation.
  async function handleSend(message: string, action?: "summarize") {
    if (!chatHistory) return;
    setAiLoading(true);
    onAsk();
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
        body: JSON.stringify({ recordingId, message, action }),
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
      onAnswer();
    }
  }

  return (
    <AIAssistant
      chatHistory={chatHistory ?? []}
      loading={!chatHistory}
      loadError={loadError}
      reloading={reloading}
      onReload={() => void reload()}
      aiLoading={aiLoading}
      aiError={aiError}
      chatInput={chatInput}
      setChatInput={setChatInput}
      handleSend={handleSend}
    />
  );
}
