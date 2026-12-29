import { useEffect } from "react";

/**
 * Keep the screen on while `active`, where the browser allows it. The lock drops whenever the app
 * is hidden, so it's taken again on return.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const take = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (released) void next.release();
        else lock = next;
      } catch {
        // Refused (low battery, not allowed); the screen just sleeps as usual
      }
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, [active]);
}
