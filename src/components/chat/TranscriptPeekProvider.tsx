"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { TranscriptPeek, type PeekTranscript } from "@/components/chat/TranscriptPeek";
import { TranscriptPeekContext, type PeekSource } from "@/context/TranscriptPeekContext";
import type { TranscriptParagraph } from "@/lib/transcript";
import type { ActionResult } from "@/server/actions/result";

export type LoadTranscript = (recordingId: string) => Promise<ActionResult<{ title: string; paragraphs: TranscriptParagraph[]; marks: number[] }>>;

/** How long the pointer rests on a citation before its preview, so that passing over one shows nothing. */
const PREVIEW_AFTER_MS = 300;
/** Time to cross the gap between a citation and its box. */
const LEAVE_AFTER_MS = 200;

const LOAD_FAILED = "Couldn't load the transcript.";

/** Opens cited lectures in one box over the chat, and keeps what it has read while the chat is open. */
export function TranscriptPeekProvider({ loadTranscript, children }: { loadTranscript: LoadTranscript; children: ReactNode }) {
  const [peeked, setPeeked] = useState<(PeekSource & { pinned: boolean }) | null>(null);
  const [transcripts, setTranscripts] = useState<Record<string, PeekTranscript>>({});
  /** The recordings read or being read, by id. */
  const requested = useRef(new Set<string>());
  const box = useRef<HTMLDivElement>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const cancelPreview = () => clearTimeout(previewTimer.current);
  useEffect(() => () => clearTimeout(previewTimer.current), []);

  const load = async (recordingId: string) => {
    if (requested.current.has(recordingId)) return;
    requested.current.add(recordingId);
    const show = (transcript: PeekTranscript) => setTranscripts((all) => ({ ...all, [recordingId]: transcript }));
    show({ status: "loading" });

    const result = await loadTranscript(recordingId).catch((error: unknown) => {
      console.error("Failed to load a cited transcript", error);
      return { data: undefined, error: LOAD_FAILED };
    });
    if (result.error !== undefined) {
      requested.current.delete(recordingId);
      show({ status: "failed", error: result.error });
    } else {
      show({ status: "ready", ...result.data });
    }
  };

  const open = (source: PeekSource, pinned: boolean) => {
    cancelPreview();
    setPeeked({ ...source, pinned });
    void load(source.recordingId);
  };

  // Leaves a waiting preview alone: the pointer may have gone from this citation straight to another.
  const close = () => {
    // Only a focus that would be lost with the box: after a click outside, it is already where the user put it.
    const focused = document.activeElement;
    if (peeked?.pinned && (focused === document.body || box.current?.contains(focused))) {
      const citation = document.getElementById(peeked.id) ?? document.querySelector<HTMLElement>("[data-chat-scroll]");
      citation?.focus({ preventScroll: true });
    }
    setPeeked(null);
  };

  const preview = (source: PeekSource) => {
    cancelPreview();
    if (peeked?.pinned || peeked?.id === source.id) return;
    previewTimer.current = setTimeout(() => {
      // The answer can have moved from under the pointer without it leaving.
      if (document.getElementById(source.id)?.matches(":hover")) open(source, false);
    }, PREVIEW_AFTER_MS);
  };

  const toggle = (source: PeekSource) => {
    if (peeked?.pinned && peeked.id === source.id) close();
    else open(source, true);
  };

  return (
    <TranscriptPeekContext.Provider value={{ openId: peeked?.pinned ? peeked.id : null, preview, cancelPreview, toggle }}>
      {children}
      {peeked && (
        <TranscriptPeek
          key={peeked.id}
          ref={box}
          source={peeked}
          pinned={peeked.pinned}
          transcript={transcripts[peeked.recordingId] ?? { status: "loading" }}
          leaveAfterMs={LEAVE_AFTER_MS}
          onPin={() => setPeeked((current) => (current && !current.pinned ? { ...current, pinned: true } : current))}
          onRetry={() => void load(peeked.recordingId)}
          onClose={close}
        />
      )}
    </TranscriptPeekContext.Provider>
  );
}
