// Strength relative to body weight: the weigh-in that applies on a date, and the DOTS score.
import { convert } from "./lifting";
import type { Bodyweight } from "./types";

export type Sex = "male" | "female";

/** Body weight (kg) on a date: the latest weigh-in on or before it, else the first one after. */
export function bodyweightOn(weights: Bodyweight[], date: string): number | null {
  let before: Bodyweight | null = null;
  let after: Bodyweight | null = null;
  for (const w of weights) {
    if (w.measured_on <= date) {
      if (!before || w.measured_on > before.measured_on || (w.measured_on === before.measured_on && w.created_at > before.created_at)) before = w;
    } else if (!after || w.measured_on < after.measured_on) {
      after = w;
    }
  }
  const pick = before ?? after;
  return pick ? convert(pick.weight, pick.unit, "kg") : null;
}

/** DOTS polynomial coefficients (IPF, 2019), highest power first, and the body weights it's defined over. */
const DOTS: Record<Sex, { c: number[]; min: number; max: number }> = {
  male: { c: [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076], min: 40, max: 210 },
  female: { c: [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288], min: 40, max: 150 },
};

/** DOTS = total × 500 / (a·bw⁴ + b·bw³ + c·bw² + d·bw + e), with body weight in kg kept in range. */
export function dotsScore(totalKg: number, bodyweightKg: number, sex: Sex): number {
  const { c, min, max } = DOTS[sex];
  const bw = Math.min(max, Math.max(min, bodyweightKg));
  const denom = c.reduce((acc, k) => acc * bw + k, 0);
  return (totalKg * 500) / denom;
}
