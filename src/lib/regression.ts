// Trend lines for the progress charts: linear, exponential and logistic least-squares fits.
// d is days since the first point, so each fit's parameters read from that first day.
import { fmt } from "./lifting";

export type TrendModel = "linear" | "exponential" | "logistic";

export const TREND_MODELS: { value: TrendModel; label: string }[] = [
  { value: "linear", label: "Linear" },
  { value: "exponential", label: "Exponential" },
  { value: "logistic", label: "Logistic" },
];

/** Fewest points each model is fitted to. Logistic has three parameters, so three points would usually fit it exactly. */
export const MIN_POINTS: Record<TrendModel, number> = { linear: 2, exponential: 2, logistic: 4 };

export type FitParams =
  /** ŷ = a + b·d */
  | { model: "linear"; a: number; b: number }
  /** ŷ = a·e^(b·d) */
  | { model: "exponential"; a: number; b: number }
  /** ŷ = K / (1 + e^(−r·(d − d0))) */
  | { model: "logistic"; K: number; r: number; d0: number };

export type Fit = FitParams & {
  /** Share of the variation the curve explains, 0–1; null for a flat series. */
  r2: number | null;
  n: number;
  /** ŷ for a number of days since the first point. */
  at: (days: number) => number;
  /** Days from the first point to the last. */
  span: number;
  /** The highest value fitted. */
  top: number;
};

interface XY {
  days: number;
  value: number;
}

const DAY = 86_400_000;

/** Whole days between two YYYY-MM-DD dates. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / DAY);

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Ordinary least squares: b = Σ(dᵢ − d̄)(yᵢ − ȳ) / Σ(dᵢ − d̄)², a = ȳ − b·d̄. */
function ols(points: XY[]): { a: number; b: number } | null {
  const dMean = mean(points.map((p) => p.days));
  const yMean = mean(points.map((p) => p.value));
  let sdd = 0;
  let sdy = 0;
  for (const p of points) {
    sdd += (p.days - dMean) ** 2;
    sdy += (p.days - dMean) * (p.value - yMean);
  }
  if (sdd === 0) return null;
  const b = sdy / sdd;
  return { a: yMean - b * dMean, b };
}

/** R² = 1 − Σ(yᵢ − ŷᵢ)² / Σ(yᵢ − ȳ)², on the values themselves for every model. */
function rSquared(points: XY[], at: (d: number) => number): number | null {
  const yMean = mean(points.map((p) => p.value));
  const total = points.reduce((s, p) => s + (p.value - yMean) ** 2, 0);
  if (total === 0) return null;
  const residual = points.reduce((s, p) => s + (p.value - at(p.days)) ** 2, 0);
  return Math.max(0, 1 - residual / total);
}

const logistic = (K: number, r: number, d0: number) => (d: number) => K / (1 + Math.exp(-r * (d - d0)));

/** Solve the 3×3 system A·x = v by Gaussian elimination with partial pivoting. */
function solve3(A: number[][], v: number[]): number[] | null {
  const m = A.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-300) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < 3; r++) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = m[r][3];
    for (let k = r + 1; k < 3; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

const sse = (points: XY[], f: (d: number) => number) => points.reduce((s, p) => s + (p.value - f(p.days)) ** 2, 0);

/**
 * Logistic least squares by Levenberg–Marquardt, started from a few ceilings above the highest
 * point (each linearised as ln(K/y − 1) = −r·d + r·d0); keeps the start that fits best.
 */
function fitLogistic(points: XY[]): { K: number; r: number; d0: number } | null {
  const top = Math.max(...points.map((p) => p.value));
  let best: { K: number; r: number; d0: number; sse: number } | null = null;
  for (const scale of [1.02, 1.1, 1.3, 1.6, 2.5, 5]) {
    const K0 = top * scale;
    const line = ols(points.map((p) => ({ days: p.days, value: Math.log(K0 / p.value - 1) })));
    if (!line || line.b === 0) continue;
    let th = [K0, -line.b, line.a / -line.b];
    let cost = sse(points, logistic(th[0], th[1], th[2]));
    let lambda = 1e-3;
    for (let it = 0; it < 200 && Number.isFinite(cost); it++) {
      const [K, r, d0] = th;
      const JtJ = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      const Jtr = [0, 0, 0];
      for (const p of points) {
        const E = Math.exp(-r * (p.days - d0));
        const f = K / (1 + E);
        const g = [1 / (1 + E), (K * E * (p.days - d0)) / (1 + E) ** 2, (-K * E * r) / (1 + E) ** 2];
        for (let i = 0; i < 3; i++) {
          Jtr[i] += g[i] * (p.value - f);
          for (let j = 0; j < 3; j++) JtJ[i][j] += g[i] * g[j];
        }
      }
      const step = solve3(
        JtJ.map((row, i) => row.map((x, j) => (i === j ? x * (1 + lambda) : x))),
        Jtr,
      );
      if (!step) break;
      const next = th.map((x, i) => x + step[i]);
      const nextCost = sse(points, logistic(next[0], next[1], next[2]));
      if (Number.isFinite(nextCost) && next[0] > 0 && nextCost < cost) {
        const done = cost - nextCost < 1e-10 * (1 + cost);
        th = next;
        cost = nextCost;
        lambda = Math.max(lambda / 3, 1e-12);
        if (done) break;
      } else {
        lambda *= 4;
        if (lambda > 1e12) break;
      }
    }
    if (Number.isFinite(cost) && th.every(Number.isFinite) && th[0] > 0 && (!best || cost < best.sse)) {
      best = { K: th[0], r: th[1], d0: th[2], sse: cost };
    }
  }
  if (!best) return null;
  return { K: best.K, r: best.r, d0: best.d0 };
}

/**
 * Fit a model to points (dᵢ, yᵢ). Null when there are too few points or different days for it,
 * when exponential meets a value of zero or less, or when no logistic curve fits.
 */
export function fitTrend(points: XY[], model: TrendModel): Fit | null {
  const n = points.length;
  if (n < MIN_POINTS[model] || new Set(points.map((p) => p.days)).size < 2) return null;
  const span = Math.max(...points.map((p) => p.days)) - Math.min(...points.map((p) => p.days));
  const top = Math.max(...points.map((p) => p.value));
  const done = (params: FitParams, at: (d: number) => number): Fit => ({
    ...params,
    at,
    r2: rSquared(points, at),
    n,
    span,
    top,
  });

  if (model === "linear") {
    const line = ols(points)!;
    return done({ model, ...line }, (d) => line.a + line.b * d);
  }
  if (model === "exponential") {
    // Straight line through ln y: ln ŷ = ln a + b·d
    if (points.some((p) => p.value <= 0)) return null;
    const line = ols(points.map((p) => ({ days: p.days, value: Math.log(p.value) })))!;
    const a = Math.exp(line.a);
    return done({ model, a, b: line.b }, (d) => a * Math.exp(line.b * d));
  }
  if (points.some((p) => p.value <= 0)) return null;
  const params = fitLogistic(points);
  return params && done({ model, ...params }, logistic(params.K, params.r, params.d0));
}

/** Fit dated points, measuring days from the first one. */
export function fitDated(points: { date: string; value: number }[], model: TrendModel): Fit | null {
  if (!points.length) return null;
  const first = points[0].date;
  return fitTrend(
    points.map((p) => ({ days: daysBetween(first, p.date), value: p.value })),
    model,
  );
}

/** A coefficient to about 3 significant figures, so small rates don't round to 0. */
export function fmtCoef(x: number): string {
  const abs = Math.abs(x);
  if (abs >= 100) return fmt(abs);
  if (abs === 0) return "0";
  return String(Number(abs.toPrecision(3)));
}

const op = (x: number) => (x < 0 ? "−" : "+");

/** The fitted equation as plain text, e.g. "ŷ = 142.3 + 0.412·d" or "ŷ = 160·e^(0.00121·d)". */
export function fitEquation(fit: Fit): string {
  if (fit.model === "linear") return `ŷ = ${fmt(fit.a)} ${op(fit.b)} ${fmtCoef(fit.b)}·d`;
  if (fit.model === "exponential") return `ŷ = ${fmt(fit.a)}·e^(${fit.b < 0 ? "−" : ""}${fmtCoef(fit.b)}·d)`;
  return `ŷ = ${fmt(fit.K)} / (1 + e^(${fit.r < 0 ? "" : "−"}${fmtCoef(fit.r)}·(d ${op(-fit.d0)} ${fmtCoef(fit.d0)})))`;
}

/**
 * A rising logistic's ceiling K, when the points really level off towards it. Far above them, the
 * curve is still on its early, nearly straight stretch and K says little.
 */
export function ceiling(fit: Fit): number | null {
  return fit.model === "logistic" && fit.r > 0 && fit.K <= 1.5 * fit.top ? fit.K : null;
}

const signed = (x: number, digits = 1) => {
  const v = Math.round(x * 10 ** digits) / 10 ** digits;
  return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${fmt(Math.abs(v))}`;
};

/**
 * How fast the trend moves, e.g. "+2.9 kg a week" (linear), "+0.8% a week" (exponential,
 * e^(7b) − 1), or the logistic's slope r·ŷ·(1 − ŷ/K) at the latest point.
 */
export function weeklyChange(fit: Fit, unit: string): string {
  if (fit.model === "linear") return `${signed(fit.b * 7)} ${unit} a week`;
  if (fit.model === "exponential") return `${signed((Math.exp(7 * fit.b) - 1) * 100, 2)}% a week`;
  const y = fit.at(fit.span);
  const rate = `${signed(7 * fit.r * y * (1 - y / fit.K))} ${unit} a week now`;
  const K = ceiling(fit);
  if (K !== null) return `${rate}, levelling off at ${fmt(K)} ${unit}`;
  return fit.r > 0 ? `${rate}, not levelling off yet` : rate;
}

/** Why a model has no curve to show. */
export function noFitReason(model: TrendModel, points: { value: number }[]): string {
  if (points.length < MIN_POINTS[model]) return `Needs ${MIN_POINTS[model]} days of data for a ${model} trend.`;
  if (model !== "linear" && points.some((p) => p.value <= 0)) return `A ${model} trend needs every value above 0.`;
  return model === "logistic" ? "No logistic curve fits these points." : "Needs points on different days.";
}

/**
 * Days since the first point at which the trend reaches `target`, solving ŷ(d) = target:
 * linear d = (target − a)/b, exponential d = ln(target/a)/b, logistic d = d0 − ln(K/target − 1)/r.
 * Null when it never does (a flat line, or a logistic ceiling short of the target).
 */
export function daysToReach(fit: Fit, target: number): number | null {
  let d: number;
  if (fit.model === "linear") {
    if (fit.b === 0) return null;
    d = (target - fit.a) / fit.b;
  } else if (fit.model === "exponential") {
    if (fit.b === 0 || target <= 0) return null;
    d = Math.log(target / fit.a) / fit.b;
  } else {
    const ratio = fit.K / target - 1;
    if (fit.r === 0 || ratio <= 0) return null;
    d = fit.d0 - Math.log(ratio) / fit.r;
  }
  return Number.isFinite(d) ? d : null;
}

export type Forecast =
  /** A point has already reached it. */
  | { kind: "reached"; date: string }
  /** The trend gets there, `days` after the last point. */
  | { kind: "eta"; days: number }
  /** The trend is heading the other way, flat, or levels off short of it. */
  | { kind: "never"; ceiling: number | null };

/**
 * When the goal is (or was) reached. Its direction comes from the first point: above it, the goal
 * is reached by going up; below, by coming down (body weight, say).
 */
export function forecastGoal(points: { date: string; value: number }[], fit: Fit | null, goal: number): Forecast | null {
  if (!points.length) return null;
  const up = goal >= points[0].value;
  const hit = points.find((p) => (up ? p.value >= goal : p.value <= goal));
  if (hit) return { kind: "reached", date: hit.date };
  if (!fit) return null;
  const now = fit.at(fit.span);
  const heading = fit.at(fit.span + 1) - now;
  const K = fit.model === "logistic" ? fit.K : null;
  if (up ? heading <= 0 : heading >= 0) return { kind: "never", ceiling: null };
  const d = daysToReach(fit, goal);
  if (d === null) return { kind: "never", ceiling: K };
  // The trend line already passed it, though no point has yet: any session now
  return { kind: "eta", days: Math.max(0, d - fit.span) };
}
