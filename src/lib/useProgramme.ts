import { useCallback, useEffect, useState } from "react";
import { flush, pendingUpsert, write } from "./outbox";
import { DEFAULT_PROGRAMME, parseProgramme, type Programme } from "./programme";
import { KEYS, readLocal, writeLocal } from "./storage";
import { supabase } from "./supabase";

const loadLocal = (): Programme => parseProgramme(readLocal(KEYS.programme, null)) ?? DEFAULT_PROGRAMME;

/**
 * Each user's programme: the exercises on each day. Saved to Supabase through the offline queue
 * when signed in, on the device otherwise. Until it's first edited, it's the built-in programme.
 */
export function useProgramme(userId: string | null, onError: (message: string) => void) {
  const cloud = supabase !== null && userId !== null;
  const [programme, setProgramme] = useState<Programme>(() => (cloud ? DEFAULT_PROGRAMME : loadLocal()));
  const [loading, setLoading] = useState(cloud);

  useEffect(() => {
    if (!supabase || !userId) {
      setProgramme(loadLocal());
      setLoading(false);
      return;
    }
    const db = supabase;
    let cancelled = false;
    setLoading(true);

    (async () => {
      await flush(userId);
      const { data, error } = await db.from("programmes").select("days").maybeSingle();
      if (cancelled) return;
      // A save made offline wins over what the server (or its cached copy) says
      const row = pendingUpsert(userId, "programmes") ?? (error ? null : data);
      if (row) {
        setProgramme(parseProgramme(row.days) ?? DEFAULT_PROGRAMME);
      } else if (error) {
        if (navigator.onLine) onError("Couldn't load your programme. Check your connection and reopen the app.");
      } else {
        // First sign-in: carry over a programme edited in device-only mode
        const local = parseProgramme(readLocal(KEYS.programme, null));
        if (local) {
          const { error: upErr } = await db.from("programmes").upsert({ user_id: userId, days: local });
          if (!upErr) setProgramme(local);
        }
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, onError]);

  const save = useCallback(
    async (next: Programme) => {
      const previous = programme;
      setProgramme(next);
      if (!cloud || !userId) {
        writeLocal(KEYS.programme, next);
        return true;
      }
      const result = await write(userId, {
        table: "programmes",
        kind: "upsert",
        id: userId,
        row: { user_id: userId, days: next, updated_at: new Date().toISOString() },
      });
      if (result === "failed") {
        setProgramme(previous);
        onError("Couldn't save your programme. Try again.");
        return false;
      }
      return true;
    },
    [programme, cloud, userId, onError],
  );

  return { programme, loading, save };
}
