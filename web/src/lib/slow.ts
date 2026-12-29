import { useEffect, useState } from "react";

/** Seconds of waiting after which a page says the answer is slow. */
export const SLOW_AFTER = 5;

/** True once a wait has lasted SLOW_AFTER seconds. */
export function useSlow(): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_AFTER * 1000);
    return () => clearTimeout(t);
  }, []);
  return slow;
}
