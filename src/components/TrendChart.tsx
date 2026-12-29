import { useState, type FormEvent, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmt, niceDate } from "../lib/lifting";
import {
  daysBetween,
  fitDated,
  forecastGoal,
  fmtCoef,
  noFitReason,
  TREND_MODELS,
  weeklyChange,
  type Fit,
  type TrendModel,
} from "../lib/regression";
import { KEYS } from "../lib/storage";
import { usePersistentState } from "../lib/usePersistentState";

export interface TrendPoint {
  /** Local date, YYYY-MM-DD */
  date: string;
  value: number;
  /** Extra line in the tooltip, e.g. "127.5 kg × 9" */
  detail?: string;
  /** A new record: drawn in the record colour. */
  pr?: boolean;
}

interface Props {
  /** What the line measures; names the chart for screen readers and the tooltip. */
  label: string;
  unit: string;
  /** Sorted oldest first, at most one per date. */
  points: TrendPoint[];
  /** How each point's value is worked out, shown with the trend's formulas. */
  measure: ReactNode;
  /** A target for this chart, in `unit`, with a forecast of when the trend reaches it. */
  goal?: { value: number | null; onSave: (value: number | null) => Promise<boolean> };
}

const DAY = 86_400_000;
/** Points along a curved trend, enough for it to look smooth. */
const CURVE_STEPS = 60;
const toTime = (iso: string) => new Date(iso + "T12:00:00").getTime();
const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * One series over time: 2px line, ringed dots, crosshair tooltip, and a dashed least-squares
 * trend (linear, exponential or logistic) with its equation. The y-axis is zoomed to the data,
 * so no area fill.
 */
export function TrendChart({ label, unit, points, measure, goal }: Props) {
  const [model, setModel] = usePersistentState<TrendModel>(KEYS.trendModel, "linear");
  const fit = fitDated(points, model);
  const start = points[0]?.date ?? "";
  const data = points.map((p) => ({ ...p, t: toTime(p.date), fit: fit?.at(daysBetween(start, p.date)) }));
  const first = data[0]?.t ?? 0;
  const last = data[data.length - 1]?.t ?? 0;
  // A single point gets a few days either side so it isn't pinned to an edge
  const domain = first === last ? [first - 3 * DAY, last + 3 * DAY] : [first, last];
  const curve = fit
    ? Array.from({ length: CURVE_STEPS + 1 }, (_, i) => {
        const days = (fit.span * i) / CURVE_STEPS;
        return { t: first + days * DAY, fit: fit.at(days) };
      })
    : [];

  return (
    <div className="trend">
      <div role="img" aria-label={`${label} over time`}>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeWidth={1} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={domain}
              tickFormatter={shortDate}
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--line)" }}
              minTickGap={24}
              tickCount={4}
            />
            <YAxis
              domain={["auto", "auto"]}
              tickFormatter={(v: number) => fmt(v)}
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={44}
              tickCount={4}
            />
            <Tooltip
              cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
              content={({ active, payload }) => {
                const p = active && payload?.find((x) => x.dataKey === "value")?.payload;
                if (!p) return null;
                return (
                  <div className="chart-tip">
                    <strong>
                      {fmt(p.value)} {unit}
                    </strong>
                    <span>
                      {label} · {shortDate(p.t)}
                    </span>
                    {p.detail && <span>{p.detail}</span>}
                    {p.pr && <span className="tip-pr">New record</span>}
                    {p.fit !== undefined && (
                      <span>
                        Trend {fmt(p.fit)} {unit}
                      </span>
                    )}
                  </div>
                );
              }}
            />
            {goal?.value != null && (
              <ReferenceLine
                y={goal.value}
                stroke="var(--ok)"
                strokeWidth={1.5}
                strokeDasharray="2 3"
                ifOverflow="extendDomain"
                label={{ value: "Goal", position: "insideTopRight", fill: "var(--ok)", fontSize: 11 }}
              />
            )}
            {fit && (
              <Line
                data={curve}
                type="linear"
                dataKey="fit"
                stroke="var(--muted)"
                strokeWidth={1.5}
                strokeDasharray="5 4"
                dot={false}
                activeDot={false}
                tooltipType="none"
                isAnimationActive={false}
              />
            )}
            <Line
              type="linear"
              dataKey="value"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={(props: { cx?: number; cy?: number; index?: number; payload?: TrendPoint }) => (
                <circle
                  key={props.index}
                  cx={props.cx}
                  cy={props.cy}
                  r={props.payload?.pr ? 5 : 4}
                  fill={props.payload?.pr ? "var(--pr)" : "var(--accent)"}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              )}
              activeDot={{ r: 6, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {points.some((p) => p.pr) && (
        <p className="pr-key">
          <span className="pr-dot" aria-hidden="true" /> New record
        </p>
      )}
      {goal && <GoalRow goal={goal} unit={unit} points={points} model={model} />}
      {points.length > 1 && (
        <div className="fit">
          <div className="fit-models" role="group" aria-label="Trend line">
            {TREND_MODELS.map((m) => (
              <button key={m.value} type="button" aria-pressed={m.value === model} onClick={() => setModel(m.value)}>
                {m.label}
              </button>
            ))}
          </div>
          {fit ? (
            <>
              <p className="fit-eq">
                <span className="fit-key" aria-hidden="true" />
                <span className="math">
                  <FitFormula fit={fit} />
                </span>
                {fit.r2 !== null && <span className="math">R² = {fit.r2.toFixed(2)}</span>}
              </p>
              <p className="fit-sub">
                ŷ in {unit}, d = days since {niceDate(start, { day: "numeric", month: "short", year: "numeric" })} ·{" "}
                {weeklyChange(fit, unit)}
              </p>
            </>
          ) : (
            <p className="fit-sub">{noFitReason(model, points)}</p>
          )}
          <details className="fit-math">
            <summary>How it's calculated</summary>
            <div className="formulas">
              <p>Each point:</p>
              <p className="math">{measure}</p>
              <p>
                With d<sub>i</sub> the days since the first point and y<sub>i</sub> its value, the trend is the curve
                of the chosen shape closest to all the points (least squares):
              </p>
              <ModelMath model={model} />
              <p>How well it fits, from 0 (no better than the average) to 1 (every point on the curve):</p>
              <p className="math">
                R² = 1 −{" "}
                <Frac
                  top={
                    <>
                      Σ (y<sub>i</sub> − ŷ<sub>i</sub>)²
                    </>
                  }
                  bottom={
                    <>
                      Σ (y<sub>i</sub> − <Bar>y</Bar>)²
                    </>
                  }
                />
              </p>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

const longDate = (iso: string) => niceDate(iso, { day: "numeric", month: "short", year: "numeric" });

/** The goal, when the chosen trend reaches it, and a way to set or change it. */
function GoalRow({
  goal,
  unit,
  points,
  model,
}: {
  goal: NonNullable<Props["goal"]>;
  unit: string;
  points: TrendPoint[];
  model: TrendModel;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const n = parseFloat(draft);
    if (!(n > 0 && n < 10_000)) return;
    if (await goal.onSave(n)) setEditing(false);
  }

  if (editing) {
    return (
      <form className="goal goal-edit" onSubmit={submit}>
        <label htmlFor="goal-input">
          Goal ({unit})
          <input
            id="goal-input"
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <button type="submit" className="chip">
          Save
        </button>
        {goal.value != null && (
          <button
            type="button"
            className="link muted"
            onClick={async () => (await goal.onSave(null)) && setEditing(false)}
          >
            Remove
          </button>
        )}
        <button type="button" className="link muted" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    );
  }

  const open = () => {
    setDraft(goal.value != null ? String(Math.round(goal.value * 10) / 10) : "");
    setEditing(true);
  };
  if (goal.value == null) {
    return (
      <p className="goal">
        <button type="button" className="link" onClick={open}>
          Set a goal
        </button>
      </p>
    );
  }

  const fit = fitDated(points, model);
  const f = forecastGoal(points, fit, goal.value);
  const last = points[points.length - 1]?.date;
  let text: string;
  if (!f) text = "Needs more data for a forecast.";
  else if (f.kind === "reached") text = `Reached on ${longDate(f.date)}.`;
  else if (f.kind === "never")
    text =
      f.ceiling !== null
        ? `This trend levels off at ${fmt(f.ceiling)} ${unit}, short of it.`
        : "This trend isn't heading towards it.";
  else if (f.days > 3 * 365) text = "More than 3 years away on this trend.";
  else if (f.days < 7) text = "Any day now on this trend.";
  else {
    const eta = new Date(last + "T12:00:00");
    eta.setDate(eta.getDate() + Math.round(f.days));
    const weeks = Math.round(f.days / 7);
    text = `About ${longDate(eta.toLocaleDateString("en-CA"))} on this ${model} trend, ${weeks} ${weeks === 1 ? "week" : "weeks"} after your last point.`;
  }

  return (
    <p className="goal">
      <span className="goal-key" aria-hidden="true" />
      <span>
        <b>
          Goal {fmt(goal.value)} {unit}
        </b>{" "}
        · {text}{" "}
        <button type="button" className="link" onClick={open}>
          Change
        </button>
      </span>
    </p>
  );
}

const minus = (x: number) => (x < 0 ? "−" : "");

/** The fitted equation, typeset. */
function FitFormula({ fit }: { fit: Fit }) {
  if (fit.model === "linear") {
    return (
      <>
        ŷ = {fmt(fit.a)} {fit.b < 0 ? "−" : "+"} {fmtCoef(fit.b)}·d
      </>
    );
  }
  if (fit.model === "exponential") {
    return (
      <>
        ŷ = {fmt(fit.a)}·e
        <sup>
          {minus(fit.b)}
          {fmtCoef(fit.b)}·d
        </sup>
      </>
    );
  }
  return (
    <>
      ŷ ={" "}
      <Frac
        top={fmt(fit.K)}
        bottom={
          <>
            1 + e
            <sup>
              {fit.r < 0 ? "" : "−"}
              {fmtCoef(fit.r)}·(d {fit.d0 > 0 ? "−" : "+"} {fmtCoef(fit.d0)})
            </sup>
          </>
        }
      />
    </>
  );
}

/** The model and how its parameters are found. */
function ModelMath({ model }: { model: TrendModel }) {
  const slope = (y: ReactNode) => (
    <Frac
      top={
        <>
          Σ (d<sub>i</sub> − <Bar>d</Bar>)({y} − <Bar>{y}</Bar>)
        </>
      }
      bottom={
        <>
          Σ (d<sub>i</sub> − <Bar>d</Bar>)²
        </>
      }
    />
  );
  if (model === "linear") {
    return (
      <>
        <p className="math">ŷ = a + b·d</p>
        <p className="math">
          b = {slope(<>y<sub>i</sub></>)}, &nbsp;a = <Bar>y</Bar> − b·<Bar>d</Bar>
        </p>
        <p>
          The bars are averages. a is the trend on the first day and b the change per day (×7 for a week).
        </p>
      </>
    );
  }
  if (model === "exponential") {
    return (
      <>
        <p className="math">
          ŷ = a·e<sup>b·d</sup>, &nbsp;so ln ŷ = ln a + b·d
        </p>
        <p>A straight line is fitted to the logarithms, with ℓ<sub>i</sub> = ln y<sub>i</sub>:</p>
        <p className="math">
          b = {slope(<>ℓ<sub>i</sub></>)}, &nbsp;a = e
          <sup>
            <Bar>ℓ</Bar> − b·<Bar>d</Bar>
          </sup>
        </p>
        <p>
          The bars are averages. a is the trend on the first day; it grows by a factor e<sup>b</sup> a day, so
          (e<sup>7b</sup> − 1) × 100% a week.
        </p>
      </>
    );
  }
  return (
    <>
      <p className="math">
        ŷ ={" "}
        <Frac
          top="K"
          bottom={
            <>
              1 + e<sup>−r·(d − d₀)</sup>
            </>
          }
        />
      </p>
      <p>
        K is the ceiling the curve levels off at, r how quickly it gets there, and d₀ the day it's halfway (ŷ = K/2).
        There's no formula for these, so they're found step by step (Levenberg–Marquardt), making
      </p>
      <p className="math">
        Σ (y<sub>i</sub> − ŷ<sub>i</sub>)²
      </p>
      <p>
        as small as possible. Its slope at the latest point, r·ŷ·(1 − ŷ/K), is the change a day right now (×7 for a
        week).
      </p>
      <p>
        If K comes out far above the points (over 1.5 × the highest), they aren't levelling off yet: the curve is on
        its early, nearly straight stretch, and K says little.
      </p>
    </>
  );
}

/** A stacked fraction. */
export function Frac({ top, bottom }: { top: ReactNode; bottom: ReactNode }) {
  return (
    <span className="frac">
      <span>{top}</span>
      <span>{bottom}</span>
    </span>
  );
}

/** A mean: the letter with a bar over it. */
export function Bar({ children }: { children: ReactNode }) {
  return <span className="bar">{children}</span>;
}
