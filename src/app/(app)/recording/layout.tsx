/**
 * Saving a recording starts its summary in the background (after() in the
 * finalizeRecording action), which runs under this segment's time limit.
 */
export const maxDuration = 300;

export default function RecordingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
