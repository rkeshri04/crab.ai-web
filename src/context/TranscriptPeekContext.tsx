import { createContext, useContext } from "react";

/** A citation in an answer, by the id of its element. */
export interface PeekSource {
  id: string;
  recordingId: string;
  title: string;
  /** The moment it cites, which the box opens at; without one it opens at the start. */
  atSeconds?: number;
}

/**
 * The box that shows a cited lecture over the chat. Provided by
 * src/components/chat/TranscriptPeekProvider.tsx.
 */
export interface TranscriptPeekContextValue {
  /** The citation whose box was opened to stay, not one only previewed. */
  openId: string | null;
  /** Shows the box while the pointer rests on the citation. */
  preview: (source: PeekSource) => void;
  /** The pointer left before the preview showed. */
  cancelPreview: () => void;
  /** Opens the box to stay, or closes it if it is this citation's. */
  toggle: (source: PeekSource) => void;
}

export const TranscriptPeekContext = createContext<TranscriptPeekContextValue | null>(null);

/** Null where there is no box to open, as while a chat is loading. */
export const useTranscriptPeek = () => useContext(TranscriptPeekContext);
