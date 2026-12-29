import { useState, type FormEvent } from "react";
import { cleanNotes, cleanRests, fmt, todayISO } from "../lib/lifting";
import { DELOAD, weekLabel, type Day, type ProgrammeWeek } from "../lib/programme";
import type { Entry, NewEntry } from "../lib/types";
import { useRestTimer } from "../lib/useRestTimer";
import { useWakeLock } from "../lib/useWakeLock";
import { BackBar } from "./BackBar";
import { NotesField, PreviousNote } from "./NotesField";
import { RestTimer } from "./RestTimer";

interface Props {
  name: string;
  reps: number;
  sets: number;
  /** kg; 0 is bodyweight */
  weight: number;
  /** The numbers above are from the last time this was logged, not the programme's defaults. */
  fromLog: boolean;
  /** Describes the prescription instead of "Programme: …" (supplemental work). */
  plan?: string;
  /** The programme's reps and sets, to aim for before adding weight. */
  target?: { reps: number; sets: number };
  /** Weight to try now that the target was hit last time. */
  suggest?: number | null;
  /** The exercise's cue from the programme. */
  cue?: string;
  week: ProgrammeWeek;
  day: Day;
  existing?: Entry;
  /** The last note on this exercise, shown above the notes box. */
  lastNote?: Entry;
  onSave: (entry: NewEntry) => Promise<boolean>;
  onBack: () => void;
}

/** Log a fixed-prescription exercise, pre-filled from the programme. */
export function AccessorySession({
  name,
  reps,
  sets,
  weight,
  fromLog,
  plan,
  target,
  suggest,
  cue,
  week,
  day,
  existing,
  lastNote,
  onSave,
  onBack,
}: Props) {
  const [w, setW] = useState(() => String(existing?.weight ?? weight));
  const [r, setR] = useState(() => String(existing?.reps ?? reps));
  const [s, setS] = useState(() => String(existing?.sets ?? sets));
  const [notes, setNotes] = useState(() => existing?.notes ?? "");
  const [rests, setRests] = useState<number[]>(() => existing?.rest_seconds ?? []);
  const timer = useRestTimer();
  // The phone stays awake between sets
  useWakeLock(true);
  const [saving, setSaving] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const repsN = parseInt(r, 10);
    const setsN = parseInt(s, 10);
    if (!(repsN > 0) || !(setsN > 0)) return;
    setSaving(true);
    const ok = await onSave({
      exercise: name,
      weight: parseFloat(w) || 0,
      unit: "kg",
      reps: repsN,
      sets: setsN,
      performed_on: existing?.performed_on ?? todayISO(),
      program_week: week,
      program_day: day,
      set_results: null,
      amrap_reps: null,
      notes: cleanNotes(notes),
      rest_seconds: cleanRests(rests),
    });
    setSaving(false);
    if (ok) onBack();
  }

  const select = (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select();

  return (
    <section className="view">
      <BackBar label={`${weekLabel(week)} · Day ${day}`} onBack={onBack} />
      <div className="session-head">
        <h3>{name}</h3>
        <p className="hint">
          {plan ?? (
            <>
              {week === DELOAD ? "Deload (half the sets and reps)" : fromLog ? "Last time" : "Programme"}: {reps} × {sets}{" "}
              {weight ? `@ ${fmt(weight)} kg` : "· bodyweight"}
            </>
          )}
        </p>
      </div>
      {cue && <p className="cue">{cue}</p>}
      {!existing && suggest != null && (
        <div className="nudge">
          <p>
            You hit {reps} × {sets} at {fmt(weight)} kg last time. Time to go up?
          </p>
          <button type="button" className="chip" aria-pressed={w === String(suggest)} onClick={() => setW(String(suggest))}>
            Try {fmt(suggest)} kg
          </button>
        </div>
      )}
      {!existing && fromLog && target && weight > 0 && suggest == null && reps < target.reps && (
        <p className="hint">
          Aim for {target.reps} × {target.sets} at this weight before adding more.
        </p>
      )}
      {lastNote && <PreviousNote entry={lastNote} />}
      <form className="panel" onSubmit={submit} autoComplete="off">
        <div className="grid3">
          <label htmlFor="acc-w">
            Weight (kg)
            <input
              id="acc-w"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={w}
              placeholder="0 = bodyweight"
              onChange={(e) => setW(e.target.value)}
              onFocus={select}
            />
          </label>
          <label htmlFor="acc-r">
            Reps
            <input
              id="acc-r"
              type="number"
              inputMode="numeric"
              min="1"
              required
              value={r}
              onChange={(e) => setR(e.target.value)}
              onFocus={select}
            />
          </label>
          <label htmlFor="acc-s">
            Sets
            <input
              id="acc-s"
              type="number"
              inputMode="numeric"
              min="1"
              required
              value={s}
              onChange={(e) => setS(e.target.value)}
              onFocus={select}
            />
          </label>
        </div>
        <RestTimer timer={timer} rests={rests} onChange={setRests} />
        <NotesField id="acc-notes" value={notes} onChange={setNotes} />
        <button className="primary" type="submit" disabled={saving}>
          {existing ? `Update ${name}` : `Save ${name}`}
        </button>
      </form>
    </section>
  );
}
