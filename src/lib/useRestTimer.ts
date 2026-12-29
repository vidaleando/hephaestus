import { useEffect, useState } from "react";
import { primeRestAlert } from "./restAlert";
import { KEYS } from "./storage";
import { usePersistentState } from "./usePersistentState";

export interface RestTimer {
  running: boolean;
  /** Seconds since the stopwatch started (0 when stopped). */
  elapsed: number;
  start: () => void;
  /** Stop and return the seconds rested. */
  stop: () => number;
  cancel: () => void;
}

/**
 * The rest stopwatch. Its start time is kept on the device, so it keeps counting while the
 * screen is locked, on another screen, or after the app reloads. One runs at a time.
 */
export function useRestTimer(): RestTimer {
  const [startedAt, setStartedAt] = usePersistentState<number | null>(KEYS.restStartedAt, null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [startedAt]);

  const elapsed = startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));
  return {
    running: startedAt !== null,
    elapsed,
    start: () => {
      // Always called from a tap, which lets the alert play sound later
      primeRestAlert();
      setStartedAt(Date.now());
    },
    stop: () => {
      const seconds = startedAt === null ? 0 : Math.round((Date.now() - startedAt) / 1000);
      setStartedAt(null);
      return seconds;
    },
    cancel: () => setStartedAt(null),
  };
}
