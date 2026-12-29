import { useMemo } from "react";
import { convert, estimated1RM, fmt, niceDate, sameExercise } from "../lib/lifting";
import { LIFT_NAMES, LIFTS, type Lift } from "../lib/programme";
import { KEYS } from "../lib/storage";
import { bodyweightOn, dotsScore, type Sex } from "../lib/strength";
import type { Bodyweight, Entry } from "../lib/types";
import { usePersistentState } from "../lib/usePersistentState";

const SEXES: { value: Sex; label: string }[] = [
  { value: "male", label: "Men's" },
  { value: "female", label: "Women's" },
];

/** The latest + set of a lift with reps done: its date and estimated 1RM (kg). */
function latestEstimate(entries: Entry[], lift: Lift): { date: string; e1rm: number } | null {
  let best: Entry | null = null;
  for (const e of entries) {
    if (!e.set_results || !e.amrap_reps || !sameExercise(e.exercise, LIFT_NAMES[lift])) continue;
    if (!best || e.performed_on > best.performed_on || (e.performed_on === best.performed_on && e.created_at > best.created_at)) best = e;
  }
  return best && { date: best.performed_on, e1rm: estimated1RM(convert(best.weight, best.unit, "kg"), best.amrap_reps!) };
}

/** Each main lift against body weight, and the DOTS score of the squat, bench and deadlift total. */
export function StrengthScore({ entries, weights }: { entries: Entry[]; weights: Bodyweight[] }) {
  const [sex, setSex] = usePersistentState<Sex>(KEYS.dotsSex, "male");
  const rows = useMemo(
    () =>
      LIFTS.map((lift) => {
        const est = latestEstimate(entries, lift);
        const bw = est && bodyweightOn(weights, est.date);
        return { lift, est, bw };
      }),
    [entries, weights],
  );

  if (!rows.some((r) => r.est)) return null;

  const powerlifts = rows.filter((r) => r.lift !== "ohp");
  const total = powerlifts.every((r) => r.est) ? powerlifts.reduce((s, r) => s + r.est!.e1rm, 0) : null;
  const lastDate = powerlifts.reduce((d, r) => (r.est && r.est.date > d ? r.est.date : d), "");
  const totalBw = total !== null && weights.length ? bodyweightOn(weights, lastDate) : null;

  return (
    <div className="panel strength">
      <div>
        <h2>Strength for your body weight</h2>
        <p className="hint">
          {weights.length
            ? "Each lift's latest estimated 1-rep max, divided by your body weight at the time."
            : "Log your weight in the Body tab to compare your lifts with it."}
        </p>
      </div>
      <div className="table-wrap">
        <table className="archive">
          <thead>
            <tr>
              <th scope="col">Lift</th>
              <th scope="col" className="num">
                Est. 1RM
              </th>
              <th scope="col" className="num">
                × body weight
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ lift, est, bw }) => (
              <tr key={lift}>
                <td>{LIFT_NAMES[lift]}</td>
                <td className="num">{est ? `${fmt(est.e1rm)} kg` : "–"}</td>
                <td className="num">{est && bw ? (est.e1rm / bw).toFixed(2) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total === null ? (
        <p className="hint">Log a + set of Squat, Bench and Deadlift for a total and DOTS score.</p>
      ) : (
        <div className="dots">
          <div className="dots-head">
            <p>
              Total <b>{fmt(total)} kg</b>
              {totalBw !== null && (
                <>
                  {" "}
                  · DOTS <b>{fmt(dotsScore(total, totalBw, sex))}</b>
                </>
              )}
            </p>
            {totalBw !== null && (
              <div className="fit-models" role="group" aria-label="DOTS formula">
                {SEXES.map((s) => (
                  <button key={s.value} type="button" aria-pressed={s.value === sex} onClick={() => setSex(s.value)}>
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="sub">
            Squat + bench + deadlift estimated 1RMs.
            {totalBw !== null &&
              ` DOTS weighs the total against body weight (${fmt(totalBw)} kg on ${niceDate(lastDate, {
                day: "numeric",
                month: "short",
              })}) so lifters of any size compare, as powerlifting meets do: 500 × total ÷ a curve of body weight. As a rough guide, 300 is a solid gym lifter, 400 a competitive one and 500 elite.`}
          </p>
        </div>
      )}
    </div>
  );
}
