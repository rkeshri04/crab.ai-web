/**
 * "Check now": scans lectures one at a time. One lecture that always fails must
 * not keep the rest from being checked, but two failures in a row mean the AI or
 * the day's limit is the problem, and every further try could use up a check.
 */
export async function checkLectures(
  recordingIds: readonly string[],
  /** Resolves with why the lecture couldn't be checked, or null. */
  check: (recordingId: string) => Promise<string | null>,
  { onStart, stopped }: { onStart?: (position: number) => void; stopped?: () => boolean } = {},
): Promise<string | null> {
  let failure: string | null = null;
  let inARow = 0;
  for (const [index, id] of recordingIds.entries()) {
    if (stopped?.() || inARow === 2) break;
    onStart?.(index + 1);
    const error = await check(id);
    inARow = error === null ? 0 : inARow + 1;
    failure = error ?? failure;
  }
  return failure;
}
