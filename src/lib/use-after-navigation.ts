import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** Returns a function that has `task` run once the next page has been reached. */
export function useAfterNavigation(task: () => Promise<void> | void) {
  const pathname = usePathname();
  const expected = useRef(false);
  useEffect(() => {
    if (!expected.current) return;
    expected.current = false;
    void task();
  }, [pathname, task]);
  return useCallback(() => {
    expected.current = true;
  }, []);
}
