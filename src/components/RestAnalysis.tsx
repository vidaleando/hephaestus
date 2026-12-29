import { useMemo, type ReactNode } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmt, fmtDuration, niceDate, sameExercise, todayISO } from "../lib/lifting";
import { LIFT_NAMES, LIFTS } from "../lib/programme";
import {
  boxStats,
  fitLogNormal,
  histogram,
  MAX_REST,
  plusSetRests,
  restSamples,
  spearman,
  strength,
  summarise,
  type Box,
  type RestSample,
} from "../lib/restStats";
import { KEYS } from "../lib/storage";
import type { Entry } from "../lib/types";
import { usePersistentState } from "../lib/usePersistentState";
import { addDays } from "../lib/volume";
import { EmptyState } from "./EmptyState";
import { Stat } from "./Stat";
import { Frac, TrendChart } from "./TrendChart";

type Period = "4w" | "12w" | "all";
const PERIODS: { value: Period; label: string; days: number | null }[] = [
  { value: "4w", label: "4 weeks", days: 28 },
  { value: "12w", label: "12 weeks", days: 84 },
  { value: "all", label: "All", days: null },
];

/** "all", "main" (the 5/3/1 lifts), "other" (everything else), or "ex:<exercise>". */
type Scope = string;
const isMain = (name: string) => LIFTS.some((l) => sameExercise(name, LIFT_NAMES[l]));

/** Box plots shown at most, the exercises with the most rests. */
const MAX_BOXES = 8;

const tick = { fill: "var(--muted)", fontSize: 11 };

/** The distribution of rests timed with the stopwatch: summary, shape, by exercise and set, over time. */
export function RestAnalysis({ entries }: { entries: Entry[] }) {
  const [period, setPeriod] = usePersistentState<Period>(KEYS.restPeriod, "12w");
  const [scope, setScope] = usePersistentState<Scope>(KEYS.restScope, "all");

  const days = PERIODS.find((p) => p.value === period)?.days ?? null;
  const from = days === null ? "" : addDays(todayISO(), -days + 1);
  const { samples: inPeriod, dropped } = useMemo(() => restSamples(entries, from), [entries, from]);

  // Exercises with rests in this period, most rests first
  const exercises = useMemo(() => {
    const counts = new Map<string, { name: string; n: number }>();
    for (const s of inPeriod) {
      const k = s.exercise.toLowerCase();
      counts.set(k, { name: counts.get(k)?.name ?? s.exercise, n: (counts.get(k)?.n ?? 0) + 1 });
    }
    return [...counts.values()].sort((a, b) => b.n - a.n);
  }, [inPeriod]);

  const inScope = (s: RestSample) =>
    scope === "all" ||
    (scope === "main" && isMain(s.exercise)) ||
    (scope === "other" && !isMain(s.exercise)) ||
    (scope.startsWith("ex:") && sameExercise(s.exercise, scope.slice(3)));
  const samples = inPeriod.filter(inScope);
  const xs = samples.map((s) => s.seconds);

  const scopeOptions = [
    { value: "all", label: "All exercises" },
    { value: "main", label: "5/3/1 lifts" },
    { value: "other", label: "Everything else" },
    ...exercises.map((e) => ({ value: `ex:${e.name}`, label: `${e.name} (${e.n})` })),
  ];
  // A picked exercise with no rests in this period still shows in the list
  if (!scopeOptions.some((o) => o.value === scope)) scopeOptions.push({ value: scope, label: scope.slice(3) });

  const controls = (
    <div className="rest-controls">
      <label htmlFor="rest-scope">
        Rests of
        <select id="rest-scope" value={scope} onChange={(e) => setScope(e.target.value)}>
          {scopeOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div className="fit-models" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button key={p.value} type="button" aria-pressed={p.value === period} onClick={() => setPeriod(p.value)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (xs.length < 2) {
    return (
      <>
        {controls}
        <EmptyState title="Not enough rests timed yet">
          Use the rest stopwatch between sets and log each rest. Once there are a few, you'll see how long you usually
          rest, how much it varies, and whether longer rests help your + sets.
        </EmptyState>
      </>
    );
  }

  const sum = summarise(xs);
  const fit = fitLogNormal(xs);
  const { bins, width } = histogram(xs, fit);
  const sessions = new Set(samples.map((s) => s.date)).size;

  // By exercise (when several are in scope) and by set number
  const byExercise = scope.startsWith("ex:")
    ? []
    : exercises
        .map((e) => ({ label: e.name, xs: samples.filter((s) => sameExercise(s.exercise, e.name)).map((s) => s.seconds) }))
        .filter((r) => r.xs.length >= 3)
        .slice(0, MAX_BOXES);
  const maxIndex = Math.max(...samples.map((s) => s.index));
  const bySet = Array.from({ length: Math.min(maxIndex, 6) }, (_, i) => ({
    label: `Before set ${i + 2}`,
    xs: samples.filter((s) => s.index === i + 1).map((s) => s.seconds),
  })).filter((r) => r.xs.length >= 3);

  // Over time: the median rest of each day
  const perDay = new Map<string, number[]>();
  for (const s of samples) perDay.set(s.date, [...(perDay.get(s.date) ?? []), s.seconds]);
  const timeline = [...perDay]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, list]) => ({ date, value: summarise(list).median, detail: `${list.length} ${list.length === 1 ? "rest" : "rests"}` }));

  // Rest before a + set against reps beyond the minimum
  const plus = plusSetRests(samples);
  const rho = spearman(
    plus.map((p) => p.rest),
    plus.map((p) => p.extra),
  );

  // Exercises resting very differently make the overall histogram a blend of several
  const medians = byExercise.map((r) => summarise(r.xs).median);
  const mixed = medians.length > 1 && Math.max(...medians) > 1.8 * Math.min(...medians);

  const shape =
    sum.skew === null
      ? ""
      : sum.skew > 0.5
        ? `Skewed right (skewness ${fmt(sum.skew)}): most rests bunch around ${fmtDuration(sum.median)}, with a tail of longer ones pulling the mean up to ${fmtDuration(sum.mean)}.`
        : sum.skew < -0.5
          ? `Skewed left (skewness ${fmt(sum.skew)}): a tail of short rests pulls the mean below the median.`
          : `Fairly symmetric (skewness ${fmt(sum.skew)}): the mean and median are close.`;
  const consistency =
    sum.cv < 0.2 ? "very consistent" : sum.cv < 0.35 ? "fairly consistent" : sum.cv < 0.5 ? "quite variable" : "very variable";

  return (
    <>
      {controls}

      <div className="stats">
        <Stat label="Median rest" value={fmtDuration(sum.median)} />
        <Stat label="Middle half" value={`${fmtDuration(sum.q1)}–${fmtDuration(sum.q3)}`} compact />
        <Stat label="Rests timed" value={String(sum.n)} />
      </div>

      <div className="panel rest-stats">
        <div className="table-wrap">
          <table className="archive">
            <tbody>
              <StatRow label="Mean ± standard deviation" value={`${fmtDuration(sum.mean)} ± ${fmtDuration(sum.sd)}`} />
              <StatRow label="Shortest · longest" value={`${fmtDuration(sum.min)} · ${fmtDuration(sum.max)}`} />
              <StatRow label="Quartiles (25% · 50% · 75%)" value={`${fmtDuration(sum.q1)} · ${fmtDuration(sum.median)} · ${fmtDuration(sum.q3)}`} />
              <StatRow label="90% of rests are under" value={fmtDuration(sum.p90)} />
              <StatRow label="Coefficient of variation" value={`${Math.round(sum.cv * 100)}%`} />
              <StatRow label="Skewness" value={sum.skew === null ? "–" : fmt(sum.skew)} />
              <StatRow label="Sessions" value={String(sessions)} />
            </tbody>
          </table>
        </div>
        <p className="sub">
          Your rests are {consistency}: the standard deviation is {Math.round(sum.cv * 100)}% of the mean. {shape}
          {mixed &&
            ` Your exercises rest quite differently (medians from ${fmtDuration(Math.min(...medians))} to ${fmtDuration(Math.max(...medians))}), so these numbers blend several patterns; pick an exercise or the 5/3/1 lifts above to see each on its own.`}
          {dropped > 0 &&
            ` ${dropped} ${dropped === 1 ? "rest" : "rests"} over ${MAX_REST / 60} minutes ${dropped === 1 ? "was" : "were"} left out as the stopwatch most likely kept running.`}
        </p>
      </div>

      <div className="chart">
        <div className="note">How often each rest length comes up ({fmtDuration(width)} bins)</div>
        <div role="img" aria-label={`Histogram of ${sum.n} rests, median ${fmtDuration(sum.median)}`}>
          <ResponsiveContainer width="100%" height={200}>
            <ComposedChart
              data={bins.map((b) => ({ ...b, mid: (b.from + b.to) / 2 }))}
              margin={{ top: 16, right: 12, bottom: 0, left: 0 }}
              barCategoryGap={1}
            >
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="mid"
                type="number"
                domain={[bins[0].from, bins[bins.length - 1].to]}
                tickFormatter={fmtDuration}
                tick={tick}
                tickLine={false}
                axisLine={{ stroke: "var(--line)" }}
                tickCount={6}
              />
              <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} width={32} tickCount={4} />
              <Tooltip
                cursor={{ fill: "var(--accent-soft)" }}
                content={({ active, payload }) => {
                  const b = active && (payload?.[0]?.payload as (typeof bins)[number] | undefined);
                  if (!b) return null;
                  return (
                    <div className="chart-tip">
                      <strong>
                        {b.count} {b.count === 1 ? "rest" : "rests"}
                      </strong>
                      <span>
                        {fmtDuration(b.from)} to {fmtDuration(b.to)}
                      </span>
                      {b.expected !== undefined && <span>Curve expects {fmt(b.expected)}</span>}
                    </div>
                  );
                }}
              />
              <Bar dataKey="count" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              {fit && (
                <Line
                  dataKey="expected"
                  type="monotone"
                  stroke="var(--ink)"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
              <ReferenceLine
                x={sum.median}
                stroke="var(--ink)"
                strokeWidth={1.5}
                label={{ value: "Median", position: "top", fill: "var(--ink)", fontSize: 11 }}
              />
              <ReferenceLine x={sum.mean} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="2 3" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="rest-legend">
          <span>
            <i className="key-bar" /> Rests
          </span>
          <span>
            <i className="key-line" /> Median {fmtDuration(sum.median)}
          </span>
          <span>
            <i className="key-dots" /> Mean {fmtDuration(sum.mean)}
          </span>
          {fit && (
            <span>
              <i className="key-dash" /> Log-normal fit
            </span>
          )}
        </p>
        {fit && (
          <p className="sub rest-fit">
            Rest times can't go below zero and run long more easily than short, so they often follow a log-normal
            curve: ln t is normally distributed. Fitted with t in seconds, ln t has mean μ = {fit.mu.toFixed(3)} and
            σ = {fit.sigma.toFixed(3)}, so a typical rest is e<sup>μ</sup> = {fmtDuration(Math.exp(fit.mu))} and
            two-thirds fall between e<sup>μ−σ</sup> = {fmtDuration(Math.exp(fit.mu - fit.sigma))} and e<sup>μ+σ</sup> ={" "}
            {fmtDuration(Math.exp(fit.mu + fit.sigma))}. The curve is{" "}
            {fit.ks < 0.1 ? "a close fit" : fit.ks < 0.2 ? "a fair fit" : "a loose fit"} (its share of rests up to any
            length is at most {Math.round(fit.ks * 100)} points off yours).
          </p>
        )}
      </div>

      {byExercise.length > 1 && (
        <BoxPlots
          title="By exercise"
          note="Box: the middle half of rests, with the median inside. Whiskers reach the furthest rests within 1.5 box-lengths; dots beyond are outliers."
          rows={byExercise}
        />
      )}

      {bySet.length > 1 && (
        <BoxPlots
          title="By set"
          note={bySetNote(bySet)}
          rows={bySet}
        />
      )}

      {timeline.length >= 2 && (
        <div className="chart">
          <div className="note">Median rest per session (seconds)</div>
          <TrendChart
            label="Median rest"
            unit="s"
            points={timeline}
            measure={<>y = the median of the rests timed that day, in seconds</>}
          />
        </div>
      )}

      {(scope === "all" || scope === "main" || (scope.startsWith("ex:") && isMain(scope.slice(3)))) && (
        <div className="chart">
          <div className="note">Rest before the + set, and reps beyond the minimum</div>
          {plus.length >= 5 ? (
            <>
              <div role="img" aria-label={`Rest before each + set against extra reps, ${plus.length} + sets`}>
                <ResponsiveContainer width="100%" height={200}>
                  <ScatterChart margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--line)" />
                    <XAxis
                      dataKey="rest"
                      type="number"
                      domain={["auto", "auto"]}
                      tickFormatter={fmtDuration}
                      tick={tick}
                      tickLine={false}
                      axisLine={{ stroke: "var(--line)" }}
                      name="Rest"
                    />
                    <YAxis dataKey="extra" type="number" allowDecimals={false} tick={tick} tickLine={false} axisLine={false} width={32} name="Extra reps" />
                    <Tooltip
                      cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }}
                      content={({ active, payload }) => {
                        const p = active && (payload?.[0]?.payload as (typeof plus)[number] | undefined);
                        if (!p) return null;
                        return (
                          <div className="chart-tip">
                            <strong>
                              {p.extra >= 0 ? "+" : ""}
                              {p.extra} {Math.abs(p.extra) === 1 ? "rep" : "reps"}
                            </strong>
                            <span>
                              {p.exercise} · {niceDate(p.date, { day: "numeric", month: "short" })}
                            </span>
                            <span>Rested {fmtDuration(p.rest)}</span>
                          </div>
                        );
                      }}
                    />
                    <Scatter data={plus} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="sub">
                {rho === null
                  ? "No spread in rests or reps to compare yet."
                  : `Spearman's ρ = ${rho.toFixed(2)} over ${plus.length} + sets: ${strength(rho)} ${
                      Math.abs(rho) < 0.1 ? "link" : rho > 0 ? "tendency for longer rests to go with more reps" : "tendency for longer rests to go with fewer reps"
                    }.`}{" "}
                It measures whether one rises with the other, not that one causes it: on a hard day you may rest longer and
                still get fewer reps.{plus.length < 15 && " With under 15 + sets, take it as a first hint."}
              </p>
            </>
          ) : (
            <p className="sub rest-wait">
              Needs 5 + sets with the rest before them timed ({plus.length} so far). Time both rests on your 5/3/1 lifts to
              see whether longer rests go with more reps.
            </p>
          )}
        </div>
      )}

      <details className="fit-math rest-math">
        <summary>How it's calculated</summary>
        <div className="formulas">
          <p>For rests t₁ … tₙ, sorted:</p>
          <p className="math">
            mean t̄ = <Frac top="Σ tᵢ" bottom="n" />, &nbsp;s = √<Frac top="Σ (tᵢ − t̄)²" bottom="n − 1" />, &nbsp;CV ={" "}
            <Frac top="s" bottom="t̄" />
          </p>
          <p>
            The p-quantile sits at position (n − 1)·p in the sorted list, between neighbours when it falls between them:
            the median is p = 0.5, the quartiles 0.25 and 0.75.
          </p>
          <p className="math">
            skewness ={" "}
            <Frac top="√(n(n − 1))" bottom="n − 2" />·
            <Frac top="m₃" bottom="m₂^1.5" />, &nbsp;mₖ = <Frac top="Σ (tᵢ − t̄)ᵏ" bottom="n" />
          </p>
          <p>Log-normal fit (maximum likelihood):</p>
          <p className="math">
            μ = <Frac top="Σ ln tᵢ" bottom="n" />, &nbsp;σ = √<Frac top="Σ (ln tᵢ − μ)²" bottom="n" />, &nbsp;F(t) = Φ(
            <Frac top="ln t − μ" bottom="σ" />)
          </p>
          <p>
            Each bar's curve value is n·(F(to) − F(from)). Bins are 2·IQR·n<sup>−1/3</sup> wide (Freedman–Diaconis),
            rounded up to 15 s. The fit's gap is D = max |share of rests ≤ t − F(t)| (Kolmogorov–Smirnov).
          </p>
          <p>
            Spearman's ρ is the correlation of the ranks: each rest and each rep count is replaced by its place in order
            (ties share the average place), then
          </p>
          <p className="math">
            ρ = <Frac top="Σ (rᵢ − r̄)(qᵢ − q̄)" bottom="√(Σ (rᵢ − r̄)² · Σ (qᵢ − q̄)²)" />
          </p>
          <p>
            It runs from −1 to 1 and, unlike the ordinary correlation, isn't thrown by one very long rest. The + set's rest
            is the second one logged on a 5/3/1 lift, as the stopwatch starts when each set is marked.
          </p>
        </div>
      </details>
    </>
  );
}

function StatRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="num">{value}</td>
    </tr>
  );
}

function bySetNote(rows: { label: string; xs: number[] }[]): string {
  const first = summarise(rows[0].xs).median;
  const last = summarise(rows[rows.length - 1].xs).median;
  const diff = last - first;
  const trend =
    Math.abs(diff) < 10
      ? "Your rests stay about the same through the sets."
      : diff > 0
        ? `Rests get longer through the sets: the median goes from ${fmtDuration(first)} to ${fmtDuration(last)} as fatigue builds.`
        : `Rests get shorter through the sets: the median goes from ${fmtDuration(first)} to ${fmtDuration(last)}.`;
  return `${trend} The rest before set 2 follows set 1, and so on.`;
}

/** Horizontal box plots on one shared time axis. */
function BoxPlots({ title, note, rows }: { title: string; note: string; rows: { label: string; xs: number[] }[] }) {
  const boxes = rows.map((r) => ({ label: r.label, box: boxStats(r.xs) }));
  const lo = Math.min(...boxes.map((b) => Math.min(b.box.lo, ...b.box.outliers)));
  const hi = Math.max(...boxes.map((b) => Math.max(b.box.hi, ...b.box.outliers)));
  // Round the axis out to whole 30 s
  const min = Math.floor(lo / 30) * 30;
  const max = Math.max(min + 30, Math.ceil(hi / 30) * 30);
  const x = (t: number) => ((t - min) / (max - min)) * 100;
  const ticks = Array.from({ length: 4 }, (_, i) => min + ((max - min) * i) / 3);

  return (
    <div className="panel boxes">
      <div>
        <h2>{title}</h2>
        <p className="hint">{note}</p>
      </div>
      <div className="box-rows">
        {boxes.map(({ label, box }) => (
          <BoxRow key={label} label={label} box={box} x={x} />
        ))}
        <div className="box-row box-axis" aria-hidden="true">
          <span />
          <div className="box-ticks">
            {ticks.map((t) => (
              <span key={t} style={{ left: `${x(t)}%` }}>
                {fmtDuration(t)}
              </span>
            ))}
          </div>
          <span />
        </div>
      </div>
    </div>
  );
}

function BoxRow({ label, box, x }: { label: string; box: Box; x: (t: number) => number }) {
  const desc = `${label}: median ${fmtDuration(box.median)}, middle half ${fmtDuration(box.q1)} to ${fmtDuration(box.q3)}, ${box.n} rests`;
  return (
    <div className="box-row" role="img" aria-label={desc} title={desc}>
      <span className="box-label">{label}</span>
      <svg className="box-svg" viewBox="0 0 100 20" preserveAspectRatio="none">
        <line x1={x(box.lo)} x2={x(box.q1)} y1={10} y2={10} className="box-whisker" />
        <line x1={x(box.q3)} x2={x(box.hi)} y1={10} y2={10} className="box-whisker" />
        <line x1={x(box.lo)} x2={x(box.lo)} y1={6} y2={14} className="box-whisker" />
        <line x1={x(box.hi)} x2={x(box.hi)} y1={6} y2={14} className="box-whisker" />
        <rect x={x(box.q1)} width={Math.max(0.5, x(box.q3) - x(box.q1))} y={3} height={14} className="box-body" />
        <line x1={x(box.median)} x2={x(box.median)} y1={3} y2={17} className="box-median" />
        {box.outliers.map((o, i) => (
          <line key={i} x1={x(o)} x2={x(o)} y1={7} y2={13} className="box-outlier" />
        ))}
      </svg>
      <span className="box-value">{fmtDuration(box.median)}</span>
    </div>
  );
}
