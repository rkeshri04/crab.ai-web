import { useState } from "react";

/**
 * Whether the action a control started is still running. `track` takes what its
 * handler returned; for a promise it returns one that settles with it.
 */
export function useRunning() {
  const [running, setRunning] = useState(false);
  const track = (result: unknown): Promise<unknown> | null => {
    if (!(result instanceof Promise)) return null;
    setRunning(true);
    return result.finally(() => setRunning(false));
  };
  return { running, track };
}
