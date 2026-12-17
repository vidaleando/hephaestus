import type { ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmt, niceDate } from "../lib/lifting";
import { daysBetween, fitDated, fitEquation, weeklyChange } from "../lib/regression";

export interface TrendPoint {
  /** Local date, YYYY-MM-DD */
  date: string;
  value: number;
  /** Extra line in the tooltip, e.g. "127.5 kg × 9" */
  detail?: string;
}

interface Props {
  /** What the line measures; names the chart for screen readers and the tooltip. */
  label: string;
  unit: string;
  /** Sorted oldest first, at most one per date. */
  points: TrendPoint[];
  /** How each point's value is worked out, shown with the trend's formulas. */
  measure: ReactNode;
}

const DAY = 86_400_000;
const toTime = (iso: string) => new Date(iso + "T12:00:00").getTime();
const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * One series over time: 2px line, ringed dots, crosshair tooltip, and a dashed least-squares
 * trend line with its equation. The y-axis is zoomed to the data, so no area fill.
 */
export function TrendChart({ label, unit, points, measure }: Props) {
  const fit = fitDated(points);
  const start = points[0]?.date ?? "";
  const data = points.map((p) => ({ ...p, t: toTime(p.date), fit: fit?.at(daysBetween(start, p.date)) }));
  const first = data[0]?.t ?? 0;
  const last = data[data.length - 1]?.t ?? 0;
  // A single point gets a few days either side so it isn't pinned to an edge
  const domain = first === last ? [first - 3 * DAY, last + 3 * DAY] : [first, last];

  return (
    <div className="trend" role="img" aria-label={`${label} over time`}>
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
              const p = active && payload?.[0]?.payload;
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
                  {p.fit !== undefined && (
                    <span>
                      Trend {fmt(p.fit)} {unit}
                    </span>
                  )}
                </div>
              );
            }}
          />
          {fit && (
            <Line
              type="linear"
              dataKey="fit"
              stroke="var(--muted)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              activeDot={false}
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
            dot={{ r: 4, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 }}
            activeDot={{ r: 6, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
      {fit && (
        <div className="fit">
          <p className="fit-eq">
            <span className="fit-key" aria-hidden="true" />
            Trend <span className="math">{fitEquation(fit)}</span>
            {fit.r2 !== null && (
              <span className="math">
                R² = {fit.r2.toFixed(2)}
              </span>
            )}
          </p>
          <p className="fit-sub">
            ŷ in {unit}, d = days since {niceDate(start, { day: "numeric", month: "short", year: "numeric" })} ·{" "}
            {weeklyChange(fit)} {unit} a week
          </p>
          <details className="fit-math">
            <summary>How it's calculated</summary>
            <div className="formulas">
              <p>Each point:</p>
              <p className="math">{measure}</p>
              <p>
                Trend: the straight line closest to all {fit.n} points (least squares), with d<sub>i</sub> the days
                since the first point and y<sub>i</sub> its value:
              </p>
              <p className="math">ŷ = a + b·d</p>
              <p className="math">
                b ={" "}
                <Frac
                  top={
                    <>
                      Σ (d<sub>i</sub> − <Bar>d</Bar>)(y<sub>i</sub> − <Bar>y</Bar>)
                    </>
                  }
                  bottom={
                    <>
                      Σ (d<sub>i</sub> − <Bar>d</Bar>)²
                    </>
                  }
                />
                , &nbsp;a = <Bar>y</Bar> − b·<Bar>d</Bar>
              </p>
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
              <p>
                <Bar>d</Bar> and <Bar>y</Bar> are the averages. b is the change per day (×7 for a week); R² runs
                from 0 (no trend) to 1 (every point on the line).
              </p>
            </div>
          </details>
        </div>
      )}
    </div>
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
