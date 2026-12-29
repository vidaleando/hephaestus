import { useState, type FormEvent } from "react";
import {
  BBB_PERCENTS,
  GROUPS,
  LIFT_NAMES,
  LIFTS,
  MAX_CUE,
  MAX_ITEMS,
  MAX_NAME,
  SUPP_LONG,
  suppName,
  type Day,
  type FixedItem,
  type Group,
  type Lift,
  type ProgrammeItem,
  type SuppScheme,
} from "../lib/programme";
import { BackBar } from "./BackBar";

interface Props {
  day: Day;
  items: ProgrammeItem[];
  /** The built-in programme's exercises for this day. */
  defaults: ProgrammeItem[];
  onSave: (items: ProgrammeItem[]) => Promise<boolean>;
  onBack: () => void;
}

type Draft =
  | { key: string; kind: "531"; lift: Lift; cue: string }
  | { key: string; kind: "supp"; lift: Lift; scheme: SuppScheme; percent: number; cue: string }
  | {
      key: string;
      kind: "fixed";
      name: string;
      reps: string;
      sets: string;
      weight: string;
      group: Group | "";
      cue: string;
      original?: FixedItem;
    };

function toDraft(item: ProgrammeItem): Draft {
  const key = crypto.randomUUID();
  const cue = item.cue ?? "";
  if (item.kind === "531") return { key, kind: "531", lift: item.lift, cue };
  if (item.kind === "supp") return { key, kind: "supp", lift: item.lift, scheme: item.scheme, percent: item.percent, cue };
  return {
    key,
    kind: "fixed",
    name: item.name,
    reps: String(item.reps),
    sets: String(item.sets),
    weight: item.weight ? String(item.weight) : "",
    group: item.group ?? "",
    cue,
    original: item,
  };
}

const draftName = (d: Draft) =>
  d.kind === "531" ? LIFT_NAMES[d.lift] : d.kind === "supp" ? suppName(d.lift, d.scheme) : d.name.trim();
const whole = (s: string, max: number) => /^\d+$/.test(s.trim()) && +s >= 1 && +s <= max;

/** Turn the drafts into programme items, or say what needs fixing first. */
function build(drafts: Draft[]): ProgrammeItem[] | string {
  const seen = new Set<string>();
  const now = new Date().toISOString();
  const out: ProgrammeItem[] = [];
  for (const d of drafts) {
    const name = draftName(d);
    if (!name) return "Give every exercise a name.";
    if (seen.has(name.toLowerCase())) return `${name} is on this day twice.`;
    seen.add(name.toLowerCase());
    const cue = d.cue.trim() ? { cue: d.cue.trim() } : {};
    if (d.kind === "531") {
      out.push({ kind: "531", lift: d.lift, name, ...cue });
      continue;
    }
    if (d.kind === "supp") {
      out.push({ kind: "supp", lift: d.lift, scheme: d.scheme, percent: d.percent, name, ...cue });
      continue;
    }
    if (!whole(d.reps, 100)) return `Reps for ${name} should be a whole number from 1 to 100.`;
    if (!whole(d.sets, 20)) return `Sets for ${name} should be a whole number from 1 to 20.`;
    const weight = d.weight.trim() === "" ? 0 : parseFloat(d.weight);
    if (!(weight >= 0 && weight < 1000)) return `Check the weight for ${name}.`;
    const item: FixedItem = { kind: "fixed", name, reps: +d.reps, sets: +d.sets, weight, ...cue };
    if (d.group) item.group = d.group;
    const o = d.original;
    // New numbers win over what was logged before them
    const changed = !o || o.reps !== item.reps || o.sets !== item.sets || o.weight !== item.weight;
    const since = changed ? now : o.since;
    out.push(since ? { ...item, since } : item);
  }
  return out;
}

/** Add, remove, reorder and change the exercises on one programme day. */
export function ProgrammeEditor({ day, items, defaults, onSave, onBack }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(() => items.map(toDraft));
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const unusedLifts = LIFTS.filter((l) => !drafts.some((d) => d.kind === "531" && d.lift === l));
  // Supplemental work goes with the day's first 5/3/1 lift by default
  const dayLift = drafts.find((d) => d.kind === "531")?.lift ?? "squat";
  const full = drafts.length >= MAX_ITEMS;

  function change(key: string, patch: Partial<Draft>) {
    setDrafts(drafts.map((d) => (d.key === key ? ({ ...d, ...patch } as Draft) : d)));
    setError("");
  }

  function move(i: number, by: number) {
    const next = [...drafts];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setDrafts(next);
  }

  function add(draft: Draft) {
    setDrafts([...drafts, draft]);
    setFresh(draft.key);
    setError("");
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const result = build(drafts);
    if (typeof result === "string") {
      setError(result);
      return;
    }
    setSaving(true);
    const ok = await onSave(result);
    setSaving(false);
    if (ok) onBack();
  }

  return (
    <section className="view">
      <BackBar label="Programme" onBack={onBack} />
      <form className="panel" onSubmit={submit} autoComplete="off" noValidate>
        <div>
          <h2>Day {day} exercises</h2>
          <p className="hint">
            Changes apply to every week from now on, and the deload week halves them. What you've already logged stays
            as it is.
          </p>
        </div>

        {drafts.length === 0 && <p className="hint">No exercises on this day yet.</p>}
        <ol className="edit-list">
          {drafts.map((d, i) => {
            const name = draftName(d) || `Exercise ${i + 1}`;
            return (
              <li key={d.key} className="edit-item">
                <div className="edit-head">
                  {d.kind === "supp" ? (
                    <select
                      className="edit-name"
                      aria-label="Supplemental lift"
                      value={d.lift}
                      onChange={(e) => change(d.key, { lift: e.target.value as Lift })}
                    >
                      {LIFTS.map((l) => (
                        <option key={l} value={l}>
                          {suppName(l, d.scheme)}
                        </option>
                      ))}
                    </select>
                  ) : d.kind === "531" ? (
                    <select
                      className="edit-name"
                      aria-label="5/3/1 lift"
                      value={d.lift} onChange={(e) => change(d.key, { lift: e.target.value as Lift })}
                    >
                      {LIFTS.filter((l) => l === d.lift || unusedLifts.includes(l)).map((l) => (
                        <option key={l} value={l}>
                          {LIFT_NAMES[l]} (5/3/1)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="edit-name"
                      type="text"
                      aria-label="Exercise name"
                      value={d.name}
                      maxLength={MAX_NAME}
                      placeholder="Exercise name"
                      autoFocus={d.key === fresh}
                      autoCapitalize="sentences"
                      onChange={(e) => change(d.key, { name: e.target.value })}
                    />
                  )}
                  <div className="edit-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${name} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${name} down`}
                      disabled={i === drafts.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="icon-btn remove"
                      aria-label={`Remove ${name}`}
                      onClick={() => setDrafts(drafts.filter((x) => x.key !== d.key))}
                    >
                      ×
                    </button>
                  </div>
                </div>
                {d.kind === "531" ? (
                  <p className="sub">Weights from your training max, with a + set each week.</p>
                ) : d.kind === "supp" ? (
                  <>
                    <div className="grid2">
                      <label htmlFor={`${d.key}-scheme`}>
                        Scheme
                        <select
                          id={`${d.key}-scheme`}
                          value={d.scheme}
                          onChange={(e) => change(d.key, { scheme: e.target.value as SuppScheme })}
                        >
                          {(["bbb", "fsl"] as SuppScheme[]).map((sc) => (
                            <option key={sc} value={sc}>
                              {sc === "bbb" ? "BBB · 5 × 10" : "FSL · 5 × 5"}
                            </option>
                          ))}
                        </select>
                      </label>
                      {d.scheme === "bbb" && (
                        <label htmlFor={`${d.key}-pct`}>
                          % of training max
                          <select
                            id={`${d.key}-pct`}
                            value={d.percent}
                            onChange={(e) => change(d.key, { percent: Number(e.target.value) })}
                          >
                            {BBB_PERCENTS.map((p) => (
                              <option key={p} value={p}>
                                {p}%
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <p className="sub">
                      {SUPP_LONG[d.scheme]}:{" "}
                      {d.scheme === "bbb"
                        ? `5 sets of 10 at ${d.percent}% of your ${LIFT_NAMES[d.lift]} training max.`
                        : `5 sets of 5 at the week's first-set % (65, 70, 75%) of your ${LIFT_NAMES[d.lift]} training max.`}{" "}
                      Moves up with the training max each cycle.
                    </p>
                  </>
                ) : (
                  <div className="grid3">
                    <label htmlFor={`${d.key}-w`}>
                      Weight (kg)
                      <input
                        id={`${d.key}-w`}
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder="Bodyweight"
                        value={d.weight}
                        onChange={(e) => change(d.key, { weight: e.target.value })}
                      />
                    </label>
                    <label htmlFor={`${d.key}-r`}>
                      Reps
                      <input
                        id={`${d.key}-r`}
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="100"
                        value={d.reps}
                        onChange={(e) => change(d.key, { reps: e.target.value })}
                      />
                    </label>
                    <label htmlFor={`${d.key}-s`}>
                      Sets
                      <input
                        id={`${d.key}-s`}
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="20"
                        value={d.sets}
                        onChange={(e) => change(d.key, { sets: e.target.value })}
                      />
                    </label>
                  </div>
                )}
                <div className="edit-extra">
                  {d.kind === "fixed" && (
                    <label htmlFor={`${d.key}-g`}>
                      Muscle group
                      <select
                        id={`${d.key}-g`}
                        value={d.group}
                        onChange={(e) => change(d.key, { group: e.target.value as Group | "" })}
                      >
                        <option value="">Not set</option>
                        {GROUPS.map((g) => (
                          <option key={g.value} value={g.value}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label htmlFor={`${d.key}-cue`}>
                    Cue, shown each time
                    <input
                      id={`${d.key}-cue`}
                      type="text"
                      value={d.cue}
                      maxLength={MAX_CUE}
                      placeholder="e.g. Elbows tucked"
                      autoCapitalize="sentences"
                      onChange={(e) => change(d.key, { cue: e.target.value })}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="edit-add">
          <button
            type="button"
            className="secondary"
            disabled={full}
            onClick={() =>
              add({ key: crypto.randomUUID(), kind: "fixed", name: "", reps: "10", sets: "3", weight: "", group: "", cue: "" })
            }
          >
            Add exercise
          </button>
          <button
            type="button"
            className="secondary"
            disabled={full || unusedLifts.length === 0}
            onClick={() => add({ key: crypto.randomUUID(), kind: "531", lift: unusedLifts[0], cue: "" })}
          >
            Add 5/3/1 lift
          </button>
          <button
            type="button"
            className="secondary"
            disabled={full}
            onClick={() =>
              add({ key: crypto.randomUUID(), kind: "supp", lift: dayLift, scheme: "bbb", percent: 50, cue: "" })
            }
          >
            Add BBB / FSL
          </button>
        </div>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={saving}>
          Save day {day}
        </button>
        <button
          type="button"
          className="link muted reset"
          onClick={() => {
            setDrafts(defaults.map(toDraft));
            setError("");
          }}
        >
          Reset to the original Day {day}
        </button>
      </form>
    </section>
  );
}
