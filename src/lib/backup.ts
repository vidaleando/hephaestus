// A backup of everything a person has entered, as one JSON file they can restore from, on this
// device or another, signed in or not.
import { NOTES_MAX, todayISO } from "./lifting";
import { LIFTS, MAX_NAME, parseProgramme, type Programme, type TrainingMaxes } from "./programme";
import type { Bodyweight, Entry } from "./types";
import { bodyweightFromRow } from "./useBodyweights";
import { entryFromRow } from "./useEntries";
import { parseGoals, type Cycle, type Goals } from "./useTrainingMaxes";

const VERSION = 1;

export interface Backup {
  app: "hephaestus";
  version: number;
  exported_at: string;
  entries: Entry[];
  bodyweights: Bodyweight[];
  maxes: TrainingMaxes;
  cycle: Cycle;
  programme: Programme;
  goals: Goals;
}

export function buildBackup(data: Omit<Backup, "app" | "version" | "exported_at">): Blob {
  const backup: Backup = { app: "hephaestus", version: VERSION, exported_at: new Date().toISOString(), ...data };
  return new Blob([JSON.stringify(backup, null, 1)], { type: "application/json" });
}

export const backupFileName = () => `Hephaestus backup ${todayISO()}.json`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(s));
const isTime = (s: string) => !Number.isNaN(Date.parse(s));
const whole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
const optional = (n: number | null | undefined, min: number, max: number) => n == null || whole(n, min, max);

/** Whether an entry would be accepted by the database (the same limits). */
function validEntry(e: Entry): boolean {
  return (
    e.exercise.trim().length >= 1 &&
    e.exercise.length <= 80 &&
    inRange(e.weight, 0, 9999) &&
    whole(e.reps, 1, 1000) &&
    whole(e.sets, 1, 100) &&
    isDate(e.performed_on) &&
    isTime(e.created_at) &&
    optional(e.program_week, 1, 4) &&
    optional(e.program_day, 1, 3) &&
    optional(e.amrap_reps, 0, 100) &&
    optional(e.cycle, 1, 100_000) &&
    (e.set_results == null || e.set_results.length <= 20) &&
    (e.notes == null || e.notes.length <= NOTES_MAX) &&
    (e.rest_seconds == null || (e.rest_seconds.length <= 50 && e.rest_seconds.every((r) => whole(r, 0, 86_399))))
  );
}

function validWeight(w: Bodyweight): boolean {
  return inRange(w.weight, 0.01, 9999) && isDate(w.measured_on) && isTime(w.created_at);
}

function parseMaxes(value: unknown): TrainingMaxes | null {
  if (!value || typeof value !== "object") return null;
  const out = {} as TrainingMaxes;
  for (const lift of LIFTS) {
    const v = (value as Record<string, unknown>)[lift];
    if (v == null) out[lift] = null;
    else if (typeof v === "number" && inRange(v, 0.01, 9999)) out[lift] = v;
    else return null;
  }
  return out;
}

function parseCycle(value: unknown): Cycle | null {
  const c = value as Record<string, unknown> | null;
  if (!c || !whole(c.number, 1, 100_000)) return null;
  const startedOn = typeof c.startedOn === "string" && isDate(c.startedOn) ? c.startedOn : null;
  return { number: c.number as number, startedOn, deload: c.deload === true };
}

export interface ParsedBackup {
  backup: Backup;
  /** Rows left out because they weren't valid. */
  skipped: number;
}

/** Read a backup file's text, or say why it can't be used. */
export function parseBackup(text: string): ParsedBackup | string {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return "That file isn't a Hephaestus backup.";
  }
  if (!raw || raw.app !== "hephaestus" || !Array.isArray(raw.entries) || !Array.isArray(raw.bodyweights)) {
    return "That file isn't a Hephaestus backup.";
  }
  if (typeof raw.version !== "number" || raw.version > VERSION) {
    return "This backup is from a newer version of Hephaestus. Reopen the app to update it, then try again.";
  }
  const maxes = parseMaxes(raw.maxes);
  const cycle = parseCycle(raw.cycle);
  const programme = parseProgramme(raw.programme);
  if (!maxes || !cycle || !programme) return "This backup is damaged and can't be restored.";
  if (Object.values(programme).some((items) => items.some((i) => i.name.length > MAX_NAME))) {
    return "This backup is damaged and can't be restored.";
  }

  const rows = (list: unknown[]) => list.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const entries = rows(raw.entries).map(entryFromRow).filter(validEntry);
  const bodyweights = rows(raw.bodyweights).map(bodyweightFromRow).filter(validWeight);
  const skipped = raw.entries.length - entries.length + (raw.bodyweights.length - bodyweights.length);
  return {
    backup: {
      app: "hephaestus",
      version: raw.version,
      exported_at: typeof raw.exported_at === "string" ? raw.exported_at : "",
      entries,
      bodyweights,
      maxes,
      cycle,
      programme,
      // Backups made before goals existed have none
      goals: parseGoals(raw.goals),
    },
    skipped,
  };
}

const ms = (iso: string) => Date.parse(iso);
const entryKey = (e: Entry) => `${e.exercise.trim().toLowerCase()}|${e.performed_on}|${ms(e.created_at)}`;
const weightKey = (w: Bodyweight) => `${w.measured_on}|${ms(w.created_at)}|${w.weight}${w.unit}`;

export interface RestorePlan {
  /** Rows not already here, each with a new id. */
  entries: Entry[];
  bodyweights: Bodyweight[];
  /** Rows in the backup that are already here. */
  existing: number;
}

/**
 * What restoring adds: the backup's rows that aren't already here (matched on what was logged and
 * when, so restoring twice adds nothing). New ids keep them from clashing with another account's.
 */
export function planRestore(backup: Backup, entries: Entry[], bodyweights: Bodyweight[]): RestorePlan {
  const haveEntries = new Set(entries.map(entryKey));
  const haveWeights = new Set(bodyweights.map(weightKey));
  const newEntries: Entry[] = [];
  const newWeights: Bodyweight[] = [];
  for (const e of backup.entries) {
    if (haveEntries.has(entryKey(e))) continue;
    haveEntries.add(entryKey(e));
    newEntries.push({ ...e, id: crypto.randomUUID() });
  }
  for (const w of backup.bodyweights) {
    if (haveWeights.has(weightKey(w))) continue;
    haveWeights.add(weightKey(w));
    newWeights.push({ ...w, id: crypto.randomUUID() });
  }
  const existing = backup.entries.length - newEntries.length + (backup.bodyweights.length - newWeights.length);
  return { entries: newEntries, bodyweights: newWeights, existing };
}
