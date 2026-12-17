// Least-squares trend lines for the progress charts. x is days since the first point, so the
// intercept is the trend's value on that first day and the slope is the change per day.
import { fmt } from "./lifting";

export interface LinearFit {
  /** ŷ at d = 0, the first point's date. */
  intercept: number;
  /** Change per day. */
  slope: number;
  /** Share of the variation the line explains, 0–1; null with fewer than 3 points or a flat series. */
  r2: number | null;
  n: number;
  /** ŷ for a number of days since the first point. */
  at: (days: number) => number;
}

const DAY = 86_400_000;

/** Whole days between two YYYY-MM-DD dates. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / DAY);

/**
 * Ordinary least squares ŷ = a + b·d over points (dᵢ, yᵢ):
 * b = Σ(dᵢ − d̄)(yᵢ − ȳ) / Σ(dᵢ − d̄)², a = ȳ − b·d̄, R² = 1 − Σ(yᵢ − ŷᵢ)² / Σ(yᵢ − ȳ)².
 * Null with fewer than two different days, where no line is defined.
 */
export function linearFit(points: { days: number; value: number }[]): LinearFit | null {
  const n = points.length;
  if (n < 2) return null;
  const dMean = points.reduce((s, p) => s + p.days, 0) / n;
  const yMean = points.reduce((s, p) => s + p.value, 0) / n;
  let sdd = 0;
  let sdy = 0;
  let syy = 0;
  for (const p of points) {
    sdd += (p.days - dMean) ** 2;
    sdy += (p.days - dMean) * (p.value - yMean);
    syy += (p.value - yMean) ** 2;
  }
  if (sdd === 0) return null;
  const slope = sdy / sdd;
  const intercept = yMean - slope * dMean;
  const at = (days: number) => intercept + slope * days;
  const residual = points.reduce((s, p) => s + (p.value - at(p.days)) ** 2, 0);
  const r2 = n >= 3 && syy > 0 ? Math.max(0, 1 - residual / syy) : null;
  return { intercept, slope, r2, n, at };
}

/** Fit dated points, measuring days from the first one. */
export function fitDated(points: { date: string; value: number }[]): LinearFit | null {
  if (!points.length) return null;
  const first = points[0].date;
  return linearFit(points.map((p) => ({ days: daysBetween(first, p.date), value: p.value })));
}

/** Slope to 2 significant decimals, so small daily changes don't round to 0. */
export function fmtSlope(slope: number): string {
  const abs = Math.abs(slope);
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 3 : 4;
  return String(Number(abs.toFixed(digits)));
}

/** "ŷ = 142.3 + 0.412·d" with the sign folded into the operator. */
export function fitEquation(fit: LinearFit): string {
  return `ŷ = ${fmt(Math.round(fit.intercept * 10) / 10)} ${fit.slope < 0 ? "−" : "+"} ${fmtSlope(fit.slope)}·d`;
}

/** Change a week along the trend, e.g. "+2.9". */
export function weeklyChange(fit: LinearFit): string {
  const w = Math.round(fit.slope * 7 * 10) / 10;
  return `${w > 0 ? "+" : w < 0 ? "−" : "±"}${fmt(Math.abs(w))}`;
}
