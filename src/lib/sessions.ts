// How long a training day took and how dense it was, worked out from when each exercise was
// saved. Only days logged as they happened count: an entry saved on another day was filled in later.
import type { Entry, Unit } from "./types";
import { entryTonnage } from "./volume";

/** Time allowed per set of the first exercise, which started before anything was saved. */
const SECONDS_PER_SET = 45;
/** Longer than this, the day wasn't one sitting (or was logged later). */
const MAX_MINUTES = 240;

export interface SessionStats {
  date: string;
  tonnage: number;
  /** Estimated minutes from the first set to the last save; null when it can't be told. */
  minutes: number | null;
  /** Average rest timed with the stopwatch, seconds; null when none were. */
  avgRest: number | null;
  exercises: number;
}

const localDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

/**
 * One day's session. Duration = last save − first save, plus the first exercise's own time (its
 * timed rests and 45 s a set), since its save came at its end.
 */
export function sessionStats(date: string, dayEntries: Entry[], unit: Unit): SessionStats {
  const tonnage = dayEntries.reduce((s, e) => s + entryTonnage(e, unit), 0);
  const rests = dayEntries.flatMap((e) => e.rest_seconds ?? []);
  const live = dayEntries
    .filter((e) => localDate(e.created_at) === date)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  let minutes: number | null = null;
  if (live.length >= 2) {
    const first = live[0];
    const firstWork =
      (first.rest_seconds ?? []).reduce((s, r) => s + r, 0) +
      (first.set_results?.length ?? first.sets) * SECONDS_PER_SET;
    const span = (Date.parse(live[live.length - 1].created_at) - Date.parse(first.created_at)) / 1000;
    const m = (span + firstWork) / 60;
    if (m <= MAX_MINUTES) minutes = m;
  }
  return {
    date,
    tonnage,
    minutes,
    avgRest: rests.length ? rests.reduce((s, r) => s + r, 0) / rests.length : null,
    exercises: dayEntries.length,
  };
}

/** Every training day's stats, newest first. */
export function allSessions(entries: Entry[], unit: Unit): SessionStats[] {
  const byDate = new Map<string, Entry[]>();
  for (const e of entries) byDate.set(e.performed_on, [...(byDate.get(e.performed_on) ?? []), e]);
  return [...byDate]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, list]) => sessionStats(date, list, unit));
}
