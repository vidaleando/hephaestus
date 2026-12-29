import { useState } from "react";
import { fmt, newRecords, niceDate, previousNote, todayISO } from "../lib/lifting";
import {
  currentPrescription,
  dayHint,
  DAY_LIST,
  DEFAULT_PROGRAMME,
  DELOAD,
  deloadPrescription,
  findSessionEntry,
  LIFT_NAMES,
  nextDeloadDay,
  nextWeight,
  nextSession,
  sessionDone,
  SESSIONS,
  setsFor,
  setWeight,
  SUPP_LONG,
  suppPrescription,
  roundToPlate,
  trainingMax,
  weekLabel,
  type Day,
  type Programme,
  type ProgrammeItem,
  type ProgrammeWeek,
  type TrainingMaxes,
  type Week,
} from "../lib/programme";
import { KEYS } from "../lib/storage";
import type { Entry, NewEntry } from "../lib/types";
import { useBackButton } from "../lib/useBackButton";
import { usePersistentState } from "../lib/usePersistentState";
import type { Cycle } from "../lib/useTrainingMaxes";
import { AccessorySession } from "./AccessorySession";
import { CycleStart } from "./CycleStart";
import { LiftSession } from "./LiftSession";
import { MaxesEditor } from "./MaxesEditor";
import { ProgrammeEditor } from "./ProgrammeEditor";
import { Segmented } from "./Segmented";

interface Props {
  entries: Entry[];
  maxes: TrainingMaxes;
  cycle: Cycle;
  programme: Programme;
  onSaveProgramme: (programme: Programme) => Promise<boolean>;
  onSaveMaxes: (maxes: TrainingMaxes) => Promise<boolean>;
  onStartCycle: (maxes: TrainingMaxes) => Promise<boolean>;
  onStartDeload: () => Promise<boolean>;
  onAdd: (entry: NewEntry) => Promise<boolean>;
  onUpdate: (id: string, entry: NewEntry) => Promise<boolean>;
  toast: (message: string) => void;
}

type Screen =
  | { name: "list" }
  | { name: "item"; index: number }
  | { name: "maxes" }
  | { name: "cycle" }
  | { name: "edit" };

const WEEK_HINTS: Record<Week, string> = { 1: "5s", 2: "3s", 3: "5/3/1" };

export function ProgrammeView({
  entries,
  maxes,
  cycle,
  programme,
  onSaveProgramme,
  onSaveMaxes,
  onStartCycle,
  onStartDeload,
  onAdd,
  onUpdate,
  toast,
}: Props) {
  const [storedWeek, setWeek] = usePersistentState<ProgrammeWeek>(KEYS.week, 1);
  const [day, setDay] = usePersistentState<Day>(KEYS.day, 1);
  const [screen, setScreen] = useState<Screen>({ name: "list" });

  // The deload week only exists once this cycle has gone into it
  const week: ProgrammeWeek = storedWeek === DELOAD && !cycle.deload ? 1 : storedWeek;
  const items = programme[day];
  const done = (w: ProgrammeWeek, d: Day) => sessionDone(programme, entries, cycle.number, w, d);
  const logged = (item: ProgrammeItem) => findSessionEntry(entries, cycle.number, week, day, item.name);
  const workingNext = nextSession(programme, entries, cycle.number);
  const deloadNext = cycle.deload ? nextDeloadDay(programme, entries, cycle.number) : null;
  const next: { week: ProgrammeWeek; day: Day } | null = cycle.deload
    ? deloadNext
      ? { week: DELOAD, day: deloadNext }
      : null
    : workingNext;
  const doneCount = SESSIONS.filter((x) => done(x.week, x.day)).length;
  const deloadDone = DAY_LIST.filter((d) => done(DELOAD, d)).length;

  const weekOptions: { value: ProgrammeWeek; label: string; hint: string }[] = ([1, 2, 3] as Week[]).map((w) => ({
    value: w,
    label: `Week ${w}`,
    hint: DAY_LIST.every((d) => done(w, d)) ? "Done ✓" : WEEK_HINTS[w],
  }));
  if (cycle.deload) {
    weekOptions.push({ value: DELOAD, label: "Deload", hint: deloadNext === null ? "Done ✓" : "Recover" });
  }
  const dayOptions = DAY_LIST.map((d) => ({
    value: d,
    label: `Day ${d}`,
    hint: done(week, d) ? `${dayHint(programme[d])} ✓` : dayHint(programme[d]),
  }));

  function goTo(w: ProgrammeWeek, d: Day) {
    setWeek(w);
    setDay(d);
  }

  const back = () => {
    setScreen({ name: "list" });
    window.scrollTo(0, 0);
  };
  // The phone's back button leaves a lift, maxes or cycle screen for the day's list
  useBackButton(screen.name !== "list", back);
  const saveFor = (existing?: Entry) => async (input: NewEntry) => {
    // New programme entries belong to the current cycle; edits keep the cycle they were logged in
    const entry = { ...input, cycle: existing ? (existing.cycle ?? 1) : cycle.number };
    const records = newRecords(entries, entry, existing?.id);
    const ok = await (existing ? onUpdate(existing.id, entry) : onAdd(entry));
    if (ok) toast(records ? `New record on ${entry.exercise}: ${records}` : `Saved ${entry.exercise}`);
    return ok;
  };
  const goToDeload = async () => {
    if (await onStartDeload()) {
      goTo(DELOAD, 1);
      toast("Deload week started");
    }
  };
  const saveMaxes = async (next: TrainingMaxes) => {
    const ok = await onSaveMaxes(next);
    if (ok) toast("Maxes saved");
    return ok;
  };

  if (screen.name === "edit") {
    return (
      <ProgrammeEditor
        day={day}
        items={items}
        defaults={DEFAULT_PROGRAMME[day]}
        onSave={async (next) => {
          const ok = await onSaveProgramme({ ...programme, [day]: next });
          if (ok) toast(`Day ${day} saved`);
          return ok;
        }}
        onBack={back}
      />
    );
  }

  if (screen.name === "maxes") {
    return <MaxesEditor maxes={maxes} onSave={saveMaxes} onBack={back} />;
  }

  if (screen.name === "cycle") {
    return (
      <CycleStart
        entries={entries}
        maxes={maxes}
        cycle={cycle.number}
        complete={workingNext === null}
        onStart={async (m) => {
          const ok = await onStartCycle(m);
          if (ok) {
            goTo(1, 1);
            toast(`Cycle ${cycle.number + 1} started`);
          }
          return ok;
        }}
        onBack={back}
      />
    );
  }

  const item = screen.name === "item" ? items[screen.index] : undefined;
  if (item) {
    const existing = logged(item);
    const lastNote = previousNote(entries, item.name, {
      excludeId: existing?.id,
      onOrBefore: existing?.performed_on ?? todayISO(),
    });
    if (item.kind === "supp" && maxes[item.lift] != null) {
      const p = suppPrescription(item, week);
      const weight = roundToPlate((p.percent / 100) * trainingMax(maxes[item.lift]!));
      return (
        <AccessorySession
          key={`${week}-${day}-${item.name}`}
          name={item.name}
          reps={p.reps}
          sets={p.sets}
          weight={weight}
          fromLog={false}
          plan={`${SUPP_LONG[item.scheme]}${week === DELOAD ? ", deload" : ""}: ${p.reps} × ${p.sets} @ ${fmt(weight)} kg (${p.percent}% of training max)`}
          cue={item.cue}
          week={week}
          day={day}
          existing={existing}
          lastNote={lastNote}
          onSave={saveFor(existing)}
          onBack={back}
        />
      );
    }
    if (item.kind === "531" && maxes[item.lift] != null) {
      return (
        <LiftSession
          cue={item.cue}
          key={`${week}-${day}-${item.name}`}
          name={item.name}
          lift={item.lift}
          week={week}
          day={day}
          oneRepMax={maxes[item.lift]!}
          existing={existing}
          lastNote={lastNote}
          onSave={saveFor(existing)}
          onBack={back}
        />
      );
    }
    if (item.kind === "fixed") {
      const usual = currentPrescription(entries, day, item);
      const now = week === DELOAD ? deloadPrescription(usual) : usual;
      return (
        <AccessorySession
          key={`${week}-${day}-${item.name}`}
          name={item.name}
          reps={now.reps}
          sets={now.sets}
          weight={now.weight}
          fromLog={now.fromLog}
          cue={item.cue}
          target={week === DELOAD ? undefined : { reps: item.reps, sets: item.sets }}
          suggest={week === DELOAD ? null : nextWeight(item, usual)}
          week={week}
          day={day}
          existing={existing}
          lastNote={lastNote}
          onSave={saveFor(existing)}
          onBack={back}
        />
      );
    }
  }

  const missing = items.filter((i) => i.kind !== "fixed" && maxes[i.lift] == null);
  const missingNames = [...new Set(missing.map((i) => (i.kind === "fixed" ? i.name : LIFT_NAMES[i.lift])))];

  return (
    <section className="view">
      <div className="cycle-bar">
        <div>
          <span className="cycle-name">Cycle {cycle.number}</span>
          <span className="sub">
            {doneCount} of {SESSIONS.length} sessions
            {cycle.deload ? ` · deload ${deloadDone} of 3` : ""}
            {cycle.startedOn ? ` · since ${niceDate(cycle.startedOn, { day: "numeric", month: "short" })}` : ""}
          </span>
        </div>
        {next && (next.week !== week || next.day !== day) && (
          <button type="button" className="chip next-up" onClick={() => goTo(next.week, next.day)}>
            Next up: {weekLabel(next.week)} · Day {next.day}
          </button>
        )}
      </div>

      {workingNext === null && !cycle.deload && (
        <div className="panel go-on">
          <p>Cycle {cycle.number} is complete. Go on to:</p>
          <div className="go-on-choices">
            <button type="button" className="primary" onClick={() => setScreen({ name: "cycle" })}>
              Next cycle
            </button>
            <button type="button" className="secondary" onClick={goToDeload}>
              Deload week
            </button>
          </div>
        </div>
      )}

      {cycle.deload && deloadNext === null && (
        <div className="notice">
          <p>Deload week done. Raise your training maxes and start the next cycle.</p>
          <button type="button" className="link" onClick={() => setScreen({ name: "cycle" })}>
            Start cycle {cycle.number + 1}
          </button>
        </div>
      )}

      {cycle.deload && week === DELOAD && (
        <aside className="deload-note">
          <strong>Deload week</strong>
          <p>
            Lighter work keeps blood flowing to repair what training has broken down, while the small stresses of the
            last three weeks recover. Skip any optional assistance days this week; extra work gets in the way of
            recovery.
          </p>
        </aside>
      )}

      <Segmented label="Week" options={weekOptions} value={week} onChange={setWeek} />
      <Segmented label="Day" options={dayOptions} value={day} onChange={setDay} />

      {missing.length > 0 && (
        <div className="notice">
          <p>
            Add your 1-rep max for {missingNames.join(" and ")} to see this day's weights.
          </p>
          <button type="button" className="link" onClick={() => setScreen({ name: "maxes" })}>
            Enter maxes
          </button>
        </div>
      )}

      <div className="day">
        <h2>
          {weekLabel(week)} · Day {day}
        </h2>
        {items.length === 0 ? (
          <p className="empty">No exercises on this day. Edit the day to add some.</p>
        ) : (
          <div className="list">
            {items.map((item, index) => {
              const entry = logged(item);
              const locked = item.kind !== "fixed" && maxes[item.lift] == null;
              return (
                <button
                  key={index}
                  type="button"
                  className="row plan-row"
                  onClick={() => setScreen(locked ? { name: "maxes" } : { name: "item", index })}
                >
                  <div className="main">
                    <div className="ex">
                      {item.name}
                      {item.kind === "531" && <span className="tag">5/3/1</span>}
                    </div>
                    <div className="nums">{describe(item, week, day, maxes, entries)}</div>
                    {item.cue && <div className="row-cue">{item.cue}</div>}
                  </div>
                  {entry ? <DoneBadge entry={entry} /> : <span className="chev" aria-hidden="true">›</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="footer-links">
        <button type="button" className="link" onClick={() => setScreen({ name: "edit" })}>
          Edit Day {day} exercises
        </button>
        <button type="button" className="link" onClick={() => setScreen({ name: "maxes" })}>
          Edit 1-rep maxes
        </button>
        {next !== null && (
          <button type="button" className="link muted" onClick={() => setScreen({ name: "cycle" })}>
            Start next cycle early
          </button>
        )}
      </div>
    </section>
  );
}

function describe(item: ProgrammeItem, week: ProgrammeWeek, day: Day, maxes: TrainingMaxes, entries: Entry[]): string {
  if (item.kind === "fixed") {
    const usual = currentPrescription(entries, day, item);
    const p = week === DELOAD ? deloadPrescription(usual) : usual;
    return `${p.reps} × ${p.sets} ${p.weight ? `@ ${fmt(p.weight)} kg` : "· bodyweight"}`;
  }
  if (item.kind === "supp") {
    const p = suppPrescription(item, week);
    const max = maxes[item.lift];
    if (max == null) return `${p.reps} × ${p.sets} · needs your ${LIFT_NAMES[item.lift]} max`;
    return `${p.reps} × ${p.sets} @ ${fmt(roundToPlate((p.percent / 100) * trainingMax(max)))} kg · ${p.percent}%`;
  }
  const sets = setsFor(week);
  const reps = sets.map((s) => `${s.reps}${s.amrap ? "+" : ""}`).join(" / ");
  const max = maxes[item.lift];
  if (max == null) return `${reps} · needs your ${LIFT_NAMES[item.lift]} max`;
  return `${reps} @ ${sets.map((s) => fmt(setWeight(max, s))).join(" / ")} kg`;
}

function DoneBadge({ entry }: { entry: Entry }) {
  if (entry.set_results) {
    const made = entry.set_results.filter(Boolean).length;
    return (
      <span className="badge" data-ok={made === entry.set_results.length || undefined}>
        {made}/{entry.set_results.length}
      </span>
    );
  }
  return (
    <span className="badge" data-ok>
      Done
    </span>
  );
}
