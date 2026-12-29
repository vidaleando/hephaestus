// The 5/3/1 Hybrid programme from "531 Diego.xlsx": three weeks, three days. Each person can
// change the exercises on each day; DEFAULT_PROGRAMME is where everyone starts.

export type Lift = "squat" | "bench" | "deadlift" | "ohp";
export type Week = 1 | 2 | 3;
/** The optional deload week runs as week 4 of a cycle, after the three working weeks. */
export const DELOAD = 4 as const;
export type ProgrammeWeek = Week | typeof DELOAD;
export type Day = 1 | 2 | 3;

export const LIFTS: Lift[] = ["squat", "bench", "deadlift", "ohp"];

export const LIFT_NAMES: Record<Lift, string> = {
  squat: "Squat",
  bench: "Bench",
  deadlift: "Deadlift",
  ohp: "OHP",
};

/** Training max as a share of the 1-rep max. */
export const TRAINING_MAX_RATIO = 0.9;

export interface MainSet {
  percent: number;
  reps: number;
  /** The last set of each week: as many reps as possible, at least `reps`. */
  amrap: boolean;
}

export const WEEK_SETS: Record<Week, MainSet[]> = {
  1: [
    { percent: 65, reps: 5, amrap: false },
    { percent: 75, reps: 5, amrap: false },
    { percent: 85, reps: 5, amrap: true },
  ],
  2: [
    { percent: 70, reps: 3, amrap: false },
    { percent: 80, reps: 3, amrap: false },
    { percent: 90, reps: 3, amrap: true },
  ],
  3: [
    { percent: 75, reps: 5, amrap: false },
    { percent: 85, reps: 3, amrap: false },
    { percent: 95, reps: 1, amrap: true },
  ],
};

/** Which way an exercise works the body, for volume per muscle group. */
export type Group = "push" | "pull" | "legs" | "core";
export const GROUPS: { value: Group; label: string }[] = [
  { value: "push", label: "Push" },
  { value: "pull", label: "Pull" },
  { value: "legs", label: "Legs" },
  { value: "core", label: "Core" },
];
export const LIFT_GROUP: Record<Lift, Group> = { squat: "legs", deadlift: "legs", bench: "push", ohp: "push" };

/** Supplemental work on a main lift: Boring But Big (5 × 10) or First Set Last (5 × 5 at the first set's %). */
export type SuppScheme = "bbb" | "fsl";
export const SUPP_NAMES: Record<SuppScheme, string> = { bbb: "BBB", fsl: "FSL" };
export const SUPP_LONG: Record<SuppScheme, string> = { bbb: "Boring But Big", fsl: "First Set Last" };

/** What every item can carry: a cue shown each time it's opened. */
interface ItemExtras {
  cue?: string;
}

export type ProgrammeItem =
  | ({ kind: "531"; lift: Lift; name: string } & ItemExtras)
  /** Sets and reps from the scheme; weight from the lift's training max. `percent` is BBB's. */
  | ({ kind: "supp"; lift: Lift; scheme: SuppScheme; percent: number; name: string } & ItemExtras)
  /**
   * `weight` in kg; 0 means bodyweight. `since` (ISO time) is when these numbers were last
   * edited: logs from before then no longer set what to do next.
   */
  | ({
      kind: "fixed";
      name: string;
      reps: number;
      sets: number;
      weight: number;
      since?: string;
      group?: Group;
    } & ItemExtras);

export type FixedItem = Extract<ProgrammeItem, { kind: "fixed" }>;
export type SuppItem = Extract<ProgrammeItem, { kind: "supp" }>;

/** The exercises on each of the three days, in order. */
export type Programme = Record<Day, ProgrammeItem[]>;

const main = (lift: Lift): ProgrammeItem => ({ kind: "531", lift, name: LIFT_NAMES[lift] });
const fixed = (name: string, reps: number, sets: number, weight: number, group: Group): ProgrammeItem => ({
  kind: "fixed",
  name,
  reps,
  sets,
  weight,
  group,
});

export const suppName = (lift: Lift, scheme: SuppScheme) => `${LIFT_NAMES[lift]} ${SUPP_NAMES[scheme]}`;
export const BBB_PERCENTS = [40, 45, 50, 55, 60, 65, 70];

/** The muscle group an item counts towards, if it has one. */
export function itemGroup(item: ProgrammeItem): Group | undefined {
  return item.kind === "fixed" ? item.group : LIFT_GROUP[item.lift];
}

export const DEFAULT_PROGRAMME: Programme = {
  1: [
    main("squat"),
    main("ohp"),
    fixed("Close grip bench", 5, 5, 50, "push"),
    fixed("Lateral raise", 15, 3, 5, "push"),
    fixed("DB row", 12, 3, 15, "pull"),
  ],
  2: [
    main("bench"),
    fixed("OHP", 5, 5, 65, "push"),
    fixed("Bent over row", 12, 3, 45, "pull"),
    fixed("Pushups", 10, 5, 0, "push"),
    fixed("Skull crushers", 12, 3, 25, "push"),
  ],
  3: [
    main("deadlift"),
    fixed("Pulldown", 5, 5, 0, "pull"),
    fixed("DB row", 12, 3, 22.5, "pull"),
    fixed("Lat pullover", 12, 3, 16.5, "pull"),
    fixed("BB curls", 15, 3, 25, "pull"),
  ],
};

export const DAY_LIST: Day[] = [1, 2, 3];

/** Most exercises on one day, and the longest exercise name. */
export const MAX_ITEMS = 15;
export const MAX_NAME = 60;
export const MAX_CUE = 200;

/** A programme read back from storage, or null if it isn't one. */
export function parseProgramme(value: unknown): Programme | null {
  if (!value || typeof value !== "object") return null;
  const out = {} as Programme;
  for (const day of DAY_LIST) {
    const items = (value as Record<string, unknown>)[day];
    if (!Array.isArray(items) || items.length > MAX_ITEMS) return null;
    out[day] = [];
    for (const raw of items as Record<string, unknown>[]) {
      const cue = typeof raw?.cue === "string" && raw.cue.trim() ? { cue: raw.cue.trim().slice(0, MAX_CUE) } : {};
      if (raw?.kind === "531" && LIFTS.includes(raw.lift as Lift)) {
        out[day].push({ ...main(raw.lift as Lift), ...cue });
      } else if (
        raw?.kind === "supp" &&
        LIFTS.includes(raw.lift as Lift) &&
        (raw.scheme === "bbb" || raw.scheme === "fsl") &&
        typeof raw.percent === "number" &&
        raw.percent >= 30 &&
        raw.percent <= 90
      ) {
        const lift = raw.lift as Lift;
        const scheme = raw.scheme as SuppScheme;
        out[day].push({ kind: "supp", lift, scheme, percent: raw.percent, name: suppName(lift, scheme), ...cue });
      } else if (
        raw?.kind === "fixed" &&
        typeof raw.name === "string" &&
        raw.name.trim() &&
        [raw.reps, raw.sets, raw.weight].every((n) => typeof n === "number" && n >= 0)
      ) {
        const item: FixedItem = { kind: "fixed", name: raw.name.trim(), reps: raw.reps as number, sets: raw.sets as number, weight: raw.weight as number, ...cue };
        if (typeof raw.since === "string") item.since = raw.since;
        if (GROUPS.some((g) => g.value === raw.group)) item.group = raw.group as Group;
        out[day].push(item);
      } else {
        return null;
      }
    }
  }
  return out;
}

/** What a day is called in the week and day pickers: its 5/3/1 lifts, or its first exercise. */
export function dayHint(items: ProgrammeItem[]): string {
  const lifts = items.filter((i) => i.kind === "531").map((i) => i.name);
  return lifts.length ? lifts.join(" · ") : (items[0]?.name ?? "Empty");
}

// ---- Deload ----

/** Half, rounded up, so nothing drops to zero (3 sets → 2, 5 reps → 3). */
const half = (n: number) => Math.max(1, Math.ceil(n / 2));

/**
 * Deload main sets: half the sets and half the reps of Week 1 (65% and 75% for 3 reps),
 * with no + set.
 */
export const DELOAD_SETS: MainSet[] = WEEK_SETS[1]
  .slice(0, half(WEEK_SETS[1].length))
  .map((s) => ({ ...s, reps: half(s.reps), amrap: false }));

/** The main sets for any programme week, deload included. */
export function setsFor(week: ProgrammeWeek): MainSet[] {
  return week === DELOAD ? DELOAD_SETS : WEEK_SETS[week];
}

/** Halve a fixed exercise's sets and reps for the deload week. */
export function deloadPrescription<T extends { reps: number; sets: number }>(p: T): T {
  return { ...p, reps: half(p.reps), sets: half(p.sets) };
}

export function weekLabel(week: ProgrammeWeek | number | null | undefined): string {
  return week === DELOAD ? "Deload" : `Week ${week}`;
}

/** Round to the nearest 2.5 kg, as the spreadsheet does. */
export function roundToPlate(kg: number): number {
  return 2.5 * Math.round(kg / 2.5);
}

export function trainingMax(oneRepMax: number): number {
  return oneRepMax * TRAINING_MAX_RATIO;
}

export function setWeight(oneRepMax: number, set: MainSet): number {
  return roundToPlate((set.percent / 100) * trainingMax(oneRepMax));
}

/**
 * Suggested training-max increase from the reps beyond the minimum on the last set:
 * 1% of the training max per extra rep, rounded down to 2.5 kg.
 */
export function suggestedIncrease(oneRepMax: number, week: Week, repsDone: number): number {
  const base = WEEK_SETS[week][2].reps;
  if (repsDone <= base) return 0;
  return 2.5 * Math.floor((0.01 * (repsDone - base) * trainingMax(oneRepMax)) / 2.5);
}

export interface CycleSuggestion {
  low: number;
  average: number;
  high: number;
  /** The + set each figure is based on, one per week that has one. */
  weeks: { week: Week; reps: number; change: number }[];
}

/**
 * Training-max change suggested by a cycle's + sets, matching the spreadsheet's
 * "Suggested Weight Increase" block: per week, 1% of the training max per rep above
 * the minimum, rounded down to 2.5 kg. Low is the smallest (and can be negative after a
 * missed + set), High the largest, Average the mean rounded down and never below zero.
 */
export function cycleSuggestion(oneRepMax: number, plusSets: { week: Week; reps: number }[]): CycleSuggestion | null {
  if (!plusSets.length) return null;
  const tm = trainingMax(oneRepMax);
  const raw = plusSets.map(({ week, reps }) => 0.01 * (reps - WEEK_SETS[week][2].reps) * tm);
  const floored = raw.map((r) => 2.5 * Math.floor(r / 2.5));
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
  return {
    low: Math.min(...floored),
    high: Math.max(...floored),
    average: Math.max(0, 2.5 * Math.floor(mean / 2.5)),
    weeks: plusSets.map((p, i) => ({ ...p, change: floored[i] })),
  };
}

export type TrainingMaxes = Record<Lift, number | null>;

// ---- Cycles ----

/** The nine sessions of a cycle, in order. */
export const SESSIONS: { week: Week; day: Day }[] = ([1, 2, 3] as Week[]).flatMap((week) =>
  ([1, 2, 3] as Day[]).map((day) => ({ week, day })),
);

interface CycleEntry {
  exercise: string;
  performed_on: string;
  created_at: string;
  program_week?: number | null;
  program_day?: number | null;
  set_results?: boolean[] | null;
  amrap_reps?: number | null;
  cycle?: number | null;
}

/** Programme entries logged before cycles existed count as cycle 1. */
export function entryCycle(e: CycleEntry): number | null {
  return e.program_week == null ? null : (e.cycle ?? 1);
}

/** Cycles with at least one programme entry, newest first. */
export function loggedCycles(entries: CycleEntry[]): number[] {
  const cycles = new Set<number>();
  for (const e of entries) {
    const c = entryCycle(e);
    if (c !== null) cycles.add(c);
  }
  return [...cycles].sort((a, b) => b - a);
}

/** The latest entry for one programme exercise in a given cycle, week and day. */
export function findSessionEntry<T extends CycleEntry>(
  entries: T[],
  cycle: number,
  week: ProgrammeWeek,
  day: Day,
  exercise: string,
): T | undefined {
  const name = exercise.trim().toLowerCase();
  return entries
    .filter(
      (e) =>
        entryCycle(e) === cycle &&
        e.program_week === week &&
        e.program_day === day &&
        e.exercise.trim().toLowerCase() === name,
    )
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    .pop();
}

/**
 * A session counts as done once all of its 5/3/1 lifts are logged, or, on a day without one,
 * all of its exercises.
 */
export function sessionDone(
  programme: Programme,
  entries: CycleEntry[],
  cycle: number,
  week: ProgrammeWeek,
  day: Day,
): boolean {
  const lifts = programme[day].filter((i) => i.kind === "531");
  if (lifts.length) return lifts.every((i) => findSessionEntry(entries, cycle, week, day, i.name)?.set_results);
  return programme[day].every((i) => findSessionEntry(entries, cycle, week, day, i.name));
}

/** The first deload day not yet done, or null once all three are. */
export function nextDeloadDay(programme: Programme, entries: CycleEntry[], cycle: number): Day | null {
  return DAY_LIST.find((d) => !sessionDone(programme, entries, cycle, DELOAD, d)) ?? null;
}

/** The first session of the cycle's three working weeks that isn't done yet, or null when they all are. */
export function nextSession(programme: Programme, entries: CycleEntry[], cycle: number): { week: Week; day: Day } | null {
  return SESSIONS.find((s) => !sessionDone(programme, entries, cycle, s.week, s.day)) ?? null;
}

/** The latest + set per week of one lift within a cycle, for the next-cycle suggestion. */
export function cyclePlusSets(entries: CycleEntry[], cycle: number, lift: Lift): { week: Week; reps: number }[] {
  const out: { week: Week; reps: number }[] = [];
  for (const week of [1, 2, 3] as Week[]) {
    const latest = entries
      .filter(
        (e) =>
          entryCycle(e) === cycle &&
          e.program_week === week &&
          e.set_results &&
          e.amrap_reps != null &&
          e.exercise.trim().toLowerCase() === LIFT_NAMES[lift].toLowerCase(),
      )
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
      .pop();
    if (latest) out.push({ week, reps: latest.amrap_reps! });
  }
  return out;
}

export interface Prescription {
  reps: number;
  sets: number;
  /** kg; 0 is bodyweight */
  weight: number;
  /** True when these numbers come from the last time it was logged, not the programme. */
  fromLog: boolean;
}

/**
 * What to do for a fixed-prescription exercise: whatever was last logged for it on this
 * programme day (so a weight you raise carries forward), or the programme's numbers until then.
 * Matched per day because the same exercise can differ between days (DB row: 15 vs 22.5 kg).
 * Editing the exercise's numbers in the programme resets this until it's logged again.
 */
export function currentPrescription(
  entries: (CycleEntry & { weight: number; unit: string; reps: number; sets: number })[],
  day: Day,
  item: FixedItem,
): Prescription {
  const name = item.name.trim().toLowerCase();
  const last = entries
    // Deload entries are halved, so they never set the prescription for normal weeks
    .filter(
      (e) =>
        e.program_day === day &&
        e.program_week !== DELOAD &&
        !e.set_results &&
        (!item.since || e.created_at > item.since) &&
        e.exercise.trim().toLowerCase() === name,
    )
    .sort((a, b) =>
      a.performed_on === b.performed_on ? (a.created_at < b.created_at ? -1 : 1) : a.performed_on < b.performed_on ? -1 : 1,
    )
    .pop();
  if (!last) return { reps: item.reps, sets: item.sets, weight: item.weight, fromLog: false };
  const kg = last.unit === "lb" ? last.weight * 0.45359237 : last.weight;
  return { reps: last.reps, sets: last.sets, weight: Math.round(kg * 100) / 100, fromLog: true };
}

/** The 1-rep max that gives a training max `increase` kg higher than today's. */
export function maxAfterIncrease(oneRepMax: number, increase: number): number {
  return Math.round(((trainingMax(oneRepMax) + increase) / TRAINING_MAX_RATIO) * 100) / 100;
}

export const EMPTY_MAXES: TrainingMaxes = { squat: null, bench: null, deadlift: null, ohp: null };

// ---- Supplemental work ----

/** A supplemental item's sets, reps and % of training max this week; halved in the deload week. */
export function suppPrescription(item: SuppItem, week: ProgrammeWeek): { percent: number; reps: number; sets: number } {
  const base =
    item.scheme === "bbb"
      ? { percent: item.percent, reps: 10, sets: 5 }
      : { percent: setsFor(week)[0].percent, reps: 5, sets: 5 };
  return week === DELOAD ? deloadPrescription(base) : base;
}

// ---- Progression ----

/**
 * Weight to try next for an accessory, once the last session hit the programme's reps and sets:
 * small steps for light weights, 5 kg for heavy leg work. Null until then, and for bodyweight work.
 */
export function nextWeight(item: FixedItem, p: Prescription): number | null {
  if (!p.fromLog || p.weight <= 0 || p.reps < item.reps || p.sets < item.sets) return null;
  const step = p.weight < 10 ? 1 : item.group === "legs" && p.weight >= 60 ? 5 : 2.5;
  return Math.round((p.weight + step) * 100) / 100;
}

/** The weeks of a cycle where a lift's + set fell short of the minimum reps. */
export function missedPlusSets(plusSets: { week: Week; reps: number }[]): { week: Week; reps: number; min: number }[] {
  return plusSets
    .map((p) => ({ ...p, min: WEEK_SETS[p.week][2].reps }))
    .filter((p) => p.reps < p.min);
}

/** 5/3/1's reset after a stall: the training max down 10%, to the nearest 2.5 kg, as a change in kg. */
export function resetChange(oneRepMax: number): number {
  return -roundToPlate(0.1 * trainingMax(oneRepMax));
}
