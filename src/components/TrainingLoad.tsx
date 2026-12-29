import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmt, niceDate, todayISO } from "../lib/lifting";
import { LIFT_NAMES, LIFTS } from "../lib/programme";
import { KEYS } from "../lib/storage";
import type { Entry, Unit } from "../lib/types";
import { usePersistentState } from "../lib/usePersistentState";
import { addDays, dailyTonnage, weekStart, weeklyLoad, weekStreak, type LoadFilter } from "../lib/volume";
import { Stat } from "./Stat";

interface Props {
  entries: Entry[];
  unit: Unit;
  /** Show a day in the calendar. */
  onPick: (iso: string) => void;
}

/** Weeks of days in the heatmap, and weeks of bars in the tonnage chart. */
const HEAT_WEEKS = 16;
const BAR_WEEKS = 12;

const FILTERS: { value: LoadFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...LIFTS.map((l) => ({ value: l, label: LIFT_NAMES[l] })),
];

const short = (iso: string) => niceDate(iso, { day: "numeric", month: "short" });
/** Tonnage for an axis tick: 12.5k rather than 12,500. */
const compact = (n: number) => (n >= 1000 ? `${fmt(n / 1000)}k` : fmt(n));

/** Which days were trained, how hard (tonnage), weekly tonnage per lift, and the week streak. */
export function TrainingLoad({ entries, unit, onPick }: Props) {
  const [filter, setFilter] = usePersistentState<LoadFilter>(KEYS.loadFilter, "all");
  const today = todayISO();
  const daily = useMemo(() => dailyTonnage(entries, unit), [entries, unit]);
  const filtered = useMemo(
    () => (filter === "all" ? daily : dailyTonnage(entries, unit, filter)),
    [daily, entries, unit, filter],
  );
  const weeks = useMemo(() => weeklyLoad(filtered, today, BAR_WEEKS), [filtered, today]);
  const streak = weekStreak(daily, today);
  const thisWeek = weeklyLoad(daily, today, 1)[0];

  // Heatmap: four shades, split at the quartiles of this window's training days
  const first = addDays(weekStart(today), -7 * (HEAT_WEEKS - 1));
  const days = Array.from({ length: HEAT_WEEKS * 7 }, (_, i) => addDays(first, i));
  const loads = days
    .map((d) => daily.get(d))
    .filter((t): t is number => t !== undefined && t > 0)
    .sort((a, b) => a - b);
  const cut = [0.25, 0.5, 0.75].map((q) => loads[Math.floor(q * (loads.length - 1))] ?? 0);
  const level = (t: number | undefined) =>
    t === undefined ? 0 : t <= cut[0] ? 1 : t <= cut[1] ? 2 : t <= cut[2] ? 3 : 4;
  const trainedDays = days.filter((d) => daily.has(d)).length;

  const average = weeks.reduce((s, w) => s + w.tonnage, 0) / weeks.length;
  const filterName = filter === "all" ? "everything" : LIFT_NAMES[filter];

  return (
    <div className="panel load">
      <div>
        <h2>Training load</h2>
        <p className="hint">
          Tonnage is weight × reps added up over every set ({unit}). Bodyweight work counts as a day trained but adds no
          tonnage.
        </p>
      </div>

      <div className="stats">
        <Stat label="This week" value={String(thisWeek.days)} unit={thisWeek.days === 1 ? "day" : "days"} />
        <Stat label="Weeks in a row" value={String(streak)} />
        <Stat label={`${HEAT_WEEKS} weeks`} value={String(trainedDays)} unit={trainedDays === 1 ? "day" : "days"} />
      </div>

      <div className="heat-wrap">
        <div className="heat" role="group" aria-label={`Days trained, last ${HEAT_WEEKS} weeks`}>
          {days.map((d) => {
            const t = daily.get(d);
            if (d > today) return <span key={d} className="heat-cell" data-future />;
            const label = `${niceDate(d, { weekday: "short", day: "numeric", month: "short" })}: ${
              t === undefined ? "rest day" : `${fmt(t)} ${unit}`
            }`;
            return (
              <button
                key={d}
                type="button"
                className="heat-cell"
                data-level={level(t)}
                data-today={d === today || undefined}
                aria-label={label}
                title={label}
                onClick={() => onPick(d)}
              />
            );
          })}
        </div>
        <div className="heat-foot">
          <span>{short(first)}</span>
          <span className="heat-key" aria-hidden="true">
            Less
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className="heat-cell" data-level={l} />
            ))}
            More
          </span>
          <span>Today</span>
        </div>
      </div>

      <div className="load-chart">
        <div className="note">Tonnage per week (Monday to Sunday), {filterName}</div>
        <div className="fit-models" role="group" aria-label="Tonnage of">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={f.value === filter} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
        <div
          role="img"
          aria-label={`Weekly tonnage of ${filterName}, last ${BAR_WEEKS} weeks: average ${fmt(average)} ${unit} a week`}
        >
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeWidth={1} />
              <XAxis
                dataKey="start"
                tickFormatter={short}
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "var(--line)" }}
                minTickGap={16}
              />
              <YAxis
                tickFormatter={compact}
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={40}
                tickCount={4}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ fill: "var(--accent-soft)" }}
                content={({ active, payload }) => {
                  const w = active && (payload?.[0]?.payload as (typeof weeks)[number] | undefined);
                  if (!w) return null;
                  return (
                    <div className="chart-tip">
                      <strong>
                        {fmt(w.tonnage)} {unit}
                      </strong>
                      <span>Week of {short(w.start)}</span>
                      <span>
                        {w.days} {w.days === 1 ? "day" : "days"} trained
                      </span>
                    </div>
                  );
                }}
              />
              <Bar dataKey="tonnage" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="sub">
          Average {fmt(average)} {unit} a week. 5/3/1 lifts count every set: the lighter ones are worked out from their
          percentages, sets marked missed count nothing, and the + set counts the reps you did.
        </p>
      </div>
    </div>
  );
}
