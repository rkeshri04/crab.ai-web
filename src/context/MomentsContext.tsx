import { createContext, useContext } from "react";

/**
 * The moments of the recording an answer is about. Provided by
 * src/app/(app)/r/[id]/RecordingDetailScreen.tsx.
 */
export interface MomentsContextValue {
  /** Where the recording ends, in seconds. A later time can't be right. */
  endSeconds: number;
  /** Shows what was said at a time. */
  goTo: (atSeconds: number) => void;
}

export const MomentsContext = createContext<MomentsContextValue | null>(null);

/** Null where a time leads nowhere: outside a recording, or without its transcript. */
export const useMoments = () => useContext(MomentsContext);
