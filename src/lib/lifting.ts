import type { Entry, Unit } from "./types";

const KG_PER_LB = 0.45359237;

export function convert(weight: number, from: Unit, to: Unit): number {
  if (from === to) return weight;
  return from === "kg" ? weight / KG_PER_LB : weight * KG_PER_LB;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function fmt(n: number): string {
  return round1(n).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** Brzycki estimate of a one-rep max, as the spreadsheet uses: 36 × weight / (37 − reps). */
export function estimated1RM(weight: number, reps: number): number {
  if (reps <= 1) return weight;
  // Brzycki breaks down near 37 reps; fall back to Epley there
  if (reps >= 30) return weight * (1 + reps / 30);
  return (36 * weight) / (37 - reps);
}

/** Signed percentage change from `from` to `to`. */
export function percentChange(from: number, to: number): number {
  return from === 0 ? 0 : ((to - from) * 100) / from;
}

export function fmtSigned(n: number, digits = 1): string {
  const r = Number(n.toFixed(digits));
  if (r === 0) return "0";
  return (r > 0 ? "+" : "−") + Math.abs(r).toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function todayISO(): string {
  return new Date().toLocaleDateString("en-CA");
}

export function niceDate(iso: string, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(iso + "T12:00:00").toLocaleDateString(
    undefined,
    opts ?? { weekday: "short", month: "short", day: "numeric" },
  );
}

export function sameExercise(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function compareAsc(a: Entry, b: Entry): number {
  if (a.performed_on !== b.performed_on) return a.performed_on < b.performed_on ? -1 : 1;
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

/** Newest first. */
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => compareAsc(b, a));
}

/** Distinct exercise names, most recently used first, keeping the first spelling seen. */
export function exerciseNames(entries: Entry[]): string[] {
  const seen = new Map<string, string>();
  for (const e of sortEntries(entries)) {
    const key = e.exercise.toLowerCase();
    if (!seen.has(key)) seen.set(key, e.exercise);
  }
  return [...seen.values()];
}

/** A personal record an entry can set: heaviest weight, best estimated 1RM, or most reps at a weight. */
export type RecordKind = "weight" | "e1rm" | "reps";

type RecordEntry = Pick<Entry, "exercise" | "weight" | "unit" | "reps" | "set_results" | "amrap_reps">;

/** The set an entry's records are judged on (kg): the + set for a 5/3/1 lift, none if it got no reps. */
function recordSet(e: RecordEntry): { kg: number; reps: number } | null {
  const kg = convert(e.weight, e.unit, "kg");
  if (e.set_results && e.amrap_reps != null) return e.amrap_reps > 0 ? { kg, reps: e.amrap_reps } : null;
  return { kg, reps: e.reps };
}

interface Bests {
  kg: number;
  e1rm: number;
  /** Most reps at each weight, keyed by kg to 0.1. */
  reps: Map<number, number>;
}

const weightKey = (kg: number) => Math.round(kg * 10);

/** Records a set beats. The first time an exercise is logged sets none; bodyweight sets only rep records. */
function beats(best: Bests | undefined, s: { kg: number; reps: number }): RecordKind[] {
  if (!best) return [];
  const out: RecordKind[] = [];
  if (s.kg > 0 && s.kg > best.kg) out.push("weight");
  if (s.kg > 0 && estimated1RM(s.kg, s.reps) > best.e1rm + 0.05) out.push("e1rm");
  const before = best.reps.get(weightKey(s.kg));
  if (before !== undefined && s.reps > before) out.push("reps");
  return out;
}

function addBest(best: Bests | undefined, s: { kg: number; reps: number }): Bests {
  const b = best ?? { kg: 0, e1rm: 0, reps: new Map() };
  b.kg = Math.max(b.kg, s.kg);
  b.e1rm = Math.max(b.e1rm, estimated1RM(s.kg, s.reps));
  const k = weightKey(s.kg);
  b.reps.set(k, Math.max(b.reps.get(k) ?? 0, s.reps));
  return b;
}

/** Entries that beat every earlier entry of the same exercise, with the records they set. */
export function personalRecords(entries: Entry[]): Map<string, RecordKind[]> {
  const out = new Map<string, RecordKind[]>();
  const bests = new Map<string, Bests>();
  for (const e of [...entries].sort(compareAsc)) {
    const s = recordSet(e);
    if (!s) continue;
    const key = e.exercise.toLowerCase();
    const kinds = beats(bests.get(key), s);
    if (kinds.length) out.set(e.id, kinds);
    bests.set(key, addBest(bests.get(key), s));
  }
  return out;
}

/** The tag shown on a record-setting entry. */
export function recordTag(kinds: RecordKind[]): string {
  return kinds.includes("weight") ? "PR" : kinds.includes("e1rm") ? "1RM PR" : "Rep PR";
}

/**
 * What an entry about to be saved beats, compared with everything logged for the exercise up to
 * its date (leaving out the entry being edited), written for a toast, e.g. "est. 1RM 116.1 kg,
 * 8 reps at 100 kg". Null when it sets no record.
 */
export function newRecords(
  entries: Entry[],
  entry: RecordEntry & { performed_on: string },
  excludeId?: string,
): string | null {
  const s = recordSet(entry);
  if (!s) return null;
  let best: Bests | undefined;
  for (const e of entries) {
    if (e.id === excludeId || e.performed_on > entry.performed_on || !sameExercise(e.exercise, entry.exercise)) continue;
    const prev = recordSet(e);
    if (prev) best = addBest(best, prev);
  }
  const kinds = beats(best, s);
  if (!kinds.length) return null;
  const unit = entry.unit;
  const w = `${fmt(convert(s.kg, "kg", unit))} ${unit}`;
  const parts = kinds.map((k) =>
    k === "weight"
      ? `heaviest ${w}`
      : k === "e1rm"
        ? `est. 1RM ${fmt(convert(estimated1RM(s.kg, s.reps), "kg", unit))} ${unit}`
        : `${s.reps} reps at ${s.kg > 0 ? w : "bodyweight"}`,
  );
  return parts.join(", ");
}

/** Flag each chart point higher than every one before it (the first point sets no record). */
export function markRecords<T extends { value: number }>(points: T[]): (T & { pr: boolean })[] {
  let best = -Infinity;
  return points.map((p, i) => {
    const pr = i > 0 && p.value > best;
    best = Math.max(best, p.value);
    return { ...p, pr };
  });
}

export const NOTES_MAX = 1000;

/** A duration as m:ss, e.g. 2:05. */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Rest times as saved: null when none were timed. */
export function cleanRests(rests: number[]): number[] | null {
  return rests.length ? rests.slice(0, 50) : null;
}

/** Trimmed notes, or null when there's nothing worth saving. */
export function cleanNotes(text: string): string | null {
  const t = text.trim().slice(0, NOTES_MAX);
  return t ? t : null;
}

/**
 * The most recent earlier note on an exercise, to show while logging it again. Skips the
 * entry being edited, and anything logged after the date being logged.
 */
export function previousNote(
  entries: Entry[],
  exercise: string,
  opts: { excludeId?: string; onOrBefore?: string } = {},
): Entry | undefined {
  return sortEntries(entries).find(
    (e) =>
      e.notes &&
      e.id !== opts.excludeId &&
      (!opts.onOrBefore || e.performed_on <= opts.onOrBefore) &&
      sameExercise(e.exercise, exercise),
  );
}
