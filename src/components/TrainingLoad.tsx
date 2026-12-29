import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { groupOf, programmeGroups } from "../lib/groups";
import { fmt, fmtDuration, niceDate, todayISO } from "../lib/lifting";
import { GROUPS, LIFT_NAMES, LIFTS, type Group, type Programme } from "../lib/programme";
import { allSessions } from "../lib/sessions";
import { KEYS } from "../lib/storage";
import type { Entry, Unit } from "../lib/types";
import { usePersistentState } from "../lib/usePersistentState";
import { addDays, dailyTonnage, entryTonnage, weekStart, weeklyLoad, weekStreak, type LoadFilter } from "../lib/volume";
import { Stat } from "./Stat";

interface Props {
  entries: Entry[];
  unit: Unit;
  programme: Programme;
  /** Show a day in the calendar. */
  onPick: (iso: string) => void;
}

/** Weeks of days in the heatmap, and weeks of bars in the tonnage chart. */
const HEAT_WEEKS = 16;
const BAR_WEEKS = 12;
/** Weeks the muscle-group split covers, and sessions in the recent list. */
const GROUP_WEEKS = 4;
const RECENT = 8;

const FILTERS: { value: LoadFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...LIFTS.map((l) => ({ value: l, label: LIFT_NAMES[l] })),
];

const short = (iso: string) => niceDate(iso, { day: "numeric", month: "short" });
/** Tonnage for an axis tick: 12.5k rather than 12,500. */
const compact = (n: number) => (n >= 1000 ? `${fmt(n / 1000)}k` : fmt(n));

/** Which days were trained, how hard (tonnage), weekly tonnage per lift, and the week streak. */
export function TrainingLoad({ entries, unit, programme, onPick }: Props) {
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

  // Sets and tonnage per muscle group over the last few weeks
  const groups = useMemo(() => {
    const known = programmeGroups(programme);
    const from = addDays(weekStart(today), -7 * (GROUP_WEEKS - 1));
    const rows = new Map<Group | "other", { sets: number; tonnage: number }>();
    for (const e of entries) {
      if (e.performed_on < from || e.performed_on > today) continue;
      const g = groupOf(e.exercise, known) ?? "other";
      const row = rows.get(g) ?? { sets: 0, tonnage: 0 };
      row.sets += e.set_results?.length ?? e.sets;
      row.tonnage += entryTonnage(e, unit);
      rows.set(g, row);
    }
    return rows;
  }, [entries, programme, unit, today]);
  const groupRows = [...GROUPS, { value: "other" as const, label: "Other" }]
    .map((g) => ({ ...g, ...(groups.get(g.value) ?? { sets: 0, tonnage: 0 }) }))
    .filter((g) => g.value !== "other" || g.sets > 0);
  const maxSets = Math.max(1, ...groupRows.map((g) => g.sets));
  const push = groups.get("push")?.sets ?? 0;
  const pull = groups.get("pull")?.sets ?? 0;

  const sessions = useMemo(() => allSessions(entries, unit).filter((x) => x.date <= today).slice(0, RECENT), [entries, unit, today]);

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

      <div className="groups">
        <div className="note">Sets per week by muscle group, last {GROUP_WEEKS} weeks</div>
        <table className="group-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Group</span>
              </th>
              <th scope="col">
                <span className="sr-only">Share</span>
              </th>
              <th scope="col" className="num">
                Sets/wk
              </th>
              <th scope="col" className="num muted">
                {unit}/wk
              </th>
            </tr>
          </thead>
          <tbody>
            {groupRows.map((g) => (
              <tr key={g.value}>
                <th scope="row">{g.label}</th>
                <td className="group-bar-cell">
                  {g.sets > 0 && <span className="group-bar" style={{ width: `${(g.sets / maxSets) * 100}%` }} />}
                </td>
                <td className="num">{fmt(g.sets / GROUP_WEEKS)}</td>
                <td className="num muted">
                  {compact(g.tonnage / GROUP_WEEKS)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sub">
          {push && pull
            ? `Push to pull is ${fmt(push / pull)} : 1 in sets${push / pull > 1.5 ? ", more pressing than pulling; extra rows or pull-ups would even it out." : push / pull < 0.67 ? ", more pulling than pressing." : ", well balanced."} `
            : ""}
          Groups come from the programme (set them in Edit day); anything else is guessed from its name.
        </p>
      </div>

      {sessions.length > 0 && (
        <div className="groups">
          <div className="note">Recent sessions</div>
          <div className="table-wrap">
            <table className="archive">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col" className="num">
                    Time
                  </th>
                  <th scope="col" className="num">
                    {unit}
                  </th>
                  <th scope="col" className="num">
                    {unit}/min
                  </th>
                  <th scope="col" className="num">
                    Rest
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((x) => (
                  <tr key={x.date} onClick={() => onPick(x.date)}>
                    <td>{short(x.date)}</td>
                    <td className="num">{x.minutes === null ? "–" : `${Math.round(x.minutes)} min`}</td>
                    <td className="num">{compact(x.tonnage)}</td>
                    <td className="num">{x.minutes ? fmt(x.tonnage / x.minutes) : "–"}</td>
                    <td className="num">{x.avgRest === null ? "–" : fmtDuration(x.avgRest)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sub">
            Time runs from the first set to the last exercise saved, estimated from when each was saved, so it shows only
            for days logged as you trained. {unit}/min is tonnage over that time; rest is the average of the rests you
            timed.
          </p>
        </div>
      )}
    </div>
  );
}
