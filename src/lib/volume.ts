// Training load: tonnage (weight × reps, summed over sets) per day and per week, and how many
// weeks in a row have had a workout. Bodyweight work (weight 0) counts as a workout but adds no load.
import { convert, sameExercise } from "./lifting";
import { DELOAD, LIFT_NAMES, roundToPlate, setsFor, type Lift, type ProgrammeWeek } from "./programme";
import type { Entry, Unit } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");
const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (iso: string) => new Date(iso + "T12:00:00");

/** The date `days` after `iso` (negative for before). */
export function addDays(iso: string, days: number): string {
  const d = fromISO(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

/** The Monday of the week `iso` falls in. */
export function weekStart(iso: string): string {
  return addDays(iso, -((fromISO(iso).getDay() + 6) % 7));
}

/**
 * Weight moved in an entry, in `unit`. A 5/3/1 lift stores only its top set, so the lighter sets
 * are worked out from their percentages; sets marked missed count nothing, and the + set counts
 * the reps done.
 */
export function entryTonnage(e: Entry, unit: Unit): number {
  const top = convert(e.weight, e.unit, unit);
  const week = e.program_week;
  if (!e.set_results || !(week === 1 || week === 2 || week === 3 || week === DELOAD)) {
    return top * e.reps * e.sets;
  }
  const sets = setsFor(week as ProgrammeWeek);
  const topPercent = sets[sets.length - 1].percent;
  return sets.reduce((sum, set, i) => {
    const reps = set.amrap ? (e.amrap_reps ?? 0) : e.set_results![i] ? set.reps : 0;
    // Same rounding to 2.5 kg as the programme
    const kg = roundToPlate((convert(top, unit, "kg") * set.percent) / topPercent);
    return sum + (i === sets.length - 1 ? top : convert(kg, "kg", unit)) * reps;
  }, 0);
}

/** "all", or one main lift (its 5/3/1 work and anything else logged under the same name). */
export type LoadFilter = "all" | Lift;

const matches = (e: Entry, filter: LoadFilter) => filter === "all" || sameExercise(e.exercise, LIFT_NAMES[filter]);

/** Tonnage per training day, in `unit`. Every day with a workout is present, even at 0. */
export function dailyTonnage(entries: Entry[], unit: Unit, filter: LoadFilter = "all"): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (!matches(e, filter)) continue;
    out.set(e.performed_on, (out.get(e.performed_on) ?? 0) + entryTonnage(e, unit));
  }
  return out;
}

export interface WeekLoad {
  /** Monday, YYYY-MM-DD */
  start: string;
  tonnage: number;
  /** Days with a workout */
  days: number;
}

/** The last `count` weeks up to the one containing `today`, oldest first. */
export function weeklyLoad(daily: Map<string, number>, today: string, count: number): WeekLoad[] {
  const first = addDays(weekStart(today), -7 * (count - 1));
  const weeks: WeekLoad[] = Array.from({ length: count }, (_, i) => ({ start: addDays(first, 7 * i), tonnage: 0, days: 0 }));
  for (const [date, tonnage] of daily) {
    if (date < first || date > today) continue;
    const week = weeks[Math.floor(daysApart(first, date) / 7)];
    week.tonnage += tonnage;
    week.days++;
  }
  return weeks;
}

const daysApart = (from: string, to: string) => Math.round((fromISO(to).getTime() - fromISO(from).getTime()) / 86_400_000);

/**
 * Weeks in a row with at least one workout, counting back from this week, or from last week
 * when this one has none yet (so the streak isn't lost on a Monday).
 */
export function weekStreak(daily: Map<string, number>, today: string): number {
  const trained = new Set([...daily.keys()].filter((d) => d <= today).map(weekStart));
  let week = weekStart(today);
  if (!trained.has(week)) week = addDays(week, -7);
  let streak = 0;
  while (trained.has(week)) {
    streak++;
    week = addDays(week, -7);
  }
  return streak;
}
