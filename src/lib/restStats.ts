// Statistics on the rests timed with the stopwatch: summary numbers, a histogram with a fitted
// log-normal curve, box plots, and how the rest before a + set relates to the reps done on it.
import { WEEK_SETS, type Week } from "./programme";
import type { Entry } from "./types";

/** Rests this long were almost certainly a stopwatch left running, so they're left out. */
export const MAX_REST = 20 * 60;

export interface RestSample {
  seconds: number;
  exercise: string;
  date: string;
  /** 1 for the rest before the second set, 2 before the third, … */
  index: number;
  entry: Entry;
}

/** Every timed rest on or after `from` (YYYY-MM-DD), and how many were left out as too long. */
export function restSamples(entries: Entry[], from = ""): { samples: RestSample[]; dropped: number } {
  const samples: RestSample[] = [];
  let dropped = 0;
  for (const e of entries) {
    if (!e.rest_seconds || e.performed_on < from) continue;
    e.rest_seconds.forEach((seconds, i) => {
      if (seconds <= 0) return;
      if (seconds > MAX_REST) dropped++;
      else samples.push({ seconds, exercise: e.exercise, date: e.performed_on, index: i + 1, entry: e });
    });
  }
  return { samples, dropped };
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
export const mean = (xs: number[]) => sum(xs) / xs.length;

/** The p-quantile of sorted values, interpolating between neighbours: position (n − 1)·p. */
export function quantile(sorted: number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface Summary {
  n: number;
  mean: number;
  /** Sample standard deviation (n − 1); 0 for a single value. */
  sd: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  p90: number;
  max: number;
  /** sd / mean */
  cv: number;
  /** Adjusted Fisher–Pearson skewness; null below 3 values. */
  skew: number | null;
}

export function summarise(xs: number[]): Summary {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  const m = mean(s);
  const sd = n > 1 ? Math.sqrt(sum(s.map((x) => (x - m) ** 2)) / (n - 1)) : 0;
  let skew: number | null = null;
  if (n >= 3 && sd > 0) {
    const m2 = sum(s.map((x) => (x - m) ** 2)) / n;
    const m3 = sum(s.map((x) => (x - m) ** 3)) / n;
    skew = (Math.sqrt(n * (n - 1)) / (n - 2)) * (m3 / m2 ** 1.5);
  }
  return {
    n,
    mean: m,
    sd,
    min: s[0],
    q1: quantile(s, 0.25),
    median: quantile(s, 0.5),
    q3: quantile(s, 0.75),
    p90: quantile(s, 0.9),
    max: s[n - 1],
    cv: m > 0 ? sd / m : 0,
    skew,
  };
}

/** erf(x) to about 1.5e-7 (Abramowitz & Stegun 7.1.26). */
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

export interface LogNormal {
  /** Mean and standard deviation of ln t. */
  mu: number;
  sigma: number;
  cdf: (t: number) => number;
  /** Largest gap between the share of rests up to t and the curve's (Kolmogorov–Smirnov D). */
  ks: number;
}

/** Maximum-likelihood log-normal: μ = mean of ln t, σ = their standard deviation (over n). */
export function fitLogNormal(xs: number[]): LogNormal | null {
  if (xs.length < 5) return null;
  const logs = xs.map(Math.log);
  const mu = mean(logs);
  const sigma = Math.sqrt(mean(logs.map((l) => (l - mu) ** 2)));
  if (!(sigma > 0)) return null;
  const cdf = (t: number) => (t <= 0 ? 0 : 0.5 * (1 + erf((Math.log(t) - mu) / (sigma * Math.SQRT2))));
  const s = [...xs].sort((a, b) => a - b);
  let ks = 0;
  s.forEach((x, i) => {
    const f = cdf(x);
    ks = Math.max(ks, Math.abs((i + 1) / s.length - f), Math.abs(i / s.length - f));
  });
  return { mu, sigma, cdf, ks };
}

export interface Bin {
  from: number;
  to: number;
  count: number;
  /** Rests the fitted curve expects in this bin: n·(F(to) − F(from)). */
  expected?: number;
}

/**
 * Histogram with Freedman–Diaconis bins, h = 2·IQR·n^(−1/3), rounded up to whole 15 s (and wider if
 * it would make more than 24 bins).
 */
export function histogram(xs: number[], fit: LogNormal | null): { bins: Bin[]; width: number } {
  const s = summarise(xs);
  const fd = 2 * (s.q3 - s.q1) * Math.cbrt(xs.length) ** -1;
  let width = Math.max(15, Math.ceil((fd || 30) / 15) * 15);
  while ((s.max - s.min) / width > 24) width += 15;
  const start = Math.floor(s.min / width) * width;
  const count = Math.floor((s.max - start) / width) + 1;
  const bins: Bin[] = Array.from({ length: count }, (_, i) => ({ from: start + i * width, to: start + (i + 1) * width, count: 0 }));
  for (const x of xs) bins[Math.min(count - 1, Math.floor((x - start) / width))].count++;
  if (fit) for (const b of bins) b.expected = xs.length * (fit.cdf(b.to) - fit.cdf(b.from));
  return { bins, width };
}

export interface Box {
  q1: number;
  median: number;
  q3: number;
  /** Whiskers: the furthest rests within 1.5 × IQR of the box. */
  lo: number;
  hi: number;
  outliers: number[];
  n: number;
}

export function boxStats(xs: number[]): Box {
  const s = [...xs].sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const fence = 1.5 * (q3 - q1);
  const inside = s.filter((x) => x >= q1 - fence && x <= q3 + fence);
  return {
    q1,
    median: quantile(s, 0.5),
    q3,
    lo: inside[0] ?? q1,
    hi: inside[inside.length - 1] ?? q3,
    outliers: s.filter((x) => x < q1 - fence || x > q3 + fence),
    n: s.length,
  };
}

/** Average ranks, ties sharing the mean of their positions. */
function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const out = Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

function pearson(x: number[], y: number[]): number | null {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  x.forEach((xi, i) => {
    sxy += (xi - mx) * (y[i] - my);
    sxx += (xi - mx) ** 2;
    syy += (y[i] - my) ** 2;
  });
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Spearman's ρ: Pearson's correlation of the ranks. Null below 5 pairs or with no spread. */
export function spearman(x: number[], y: number[]): number | null {
  return x.length < 5 ? null : pearson(ranks(x), ranks(y));
}

export interface PlusSetRest {
  date: string;
  exercise: string;
  /** Seconds rested before the + set */
  rest: number;
  /** Reps on the + set beyond the week's minimum */
  extra: number;
}

/**
 * Each 5/3/1 + set with the rest timed just before it (the second rest of the entry, as the
 * stopwatch starts after each marked set), and the reps done beyond the minimum.
 */
export function plusSetRests(samples: RestSample[]): PlusSetRest[] {
  return samples
    .filter((s) => s.index === 2 && s.entry.set_results && s.entry.amrap_reps != null && [1, 2, 3].includes(s.entry.program_week ?? 0))
    .map((s) => ({
      date: s.date,
      exercise: s.exercise,
      rest: s.seconds,
      extra: s.entry.amrap_reps! - WEEK_SETS[s.entry.program_week as Week][2].reps,
    }));
}

/** How strong a correlation is, in words. */
export function strength(rho: number): string {
  const a = Math.abs(rho);
  return a < 0.1 ? "no" : a < 0.3 ? "a weak" : a < 0.5 ? "a moderate" : "a strong";
}
