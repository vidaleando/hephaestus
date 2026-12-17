import { useState, type FormEvent } from "react";
import {
  LIFT_NAMES,
  LIFTS,
  MAX_ITEMS,
  MAX_NAME,
  type Day,
  type FixedItem,
  type Lift,
  type ProgrammeItem,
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
  | { key: string; kind: "531"; lift: Lift }
  | { key: string; kind: "fixed"; name: string; reps: string; sets: string; weight: string; original?: FixedItem };

function toDraft(item: ProgrammeItem): Draft {
  const key = crypto.randomUUID();
  if (item.kind === "531") return { key, kind: "531", lift: item.lift };
  return {
    key,
    kind: "fixed",
    name: item.name,
    reps: String(item.reps),
    sets: String(item.sets),
    weight: item.weight ? String(item.weight) : "",
    original: item,
  };
}

const draftName = (d: Draft) => (d.kind === "531" ? LIFT_NAMES[d.lift] : d.name.trim());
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
    if (d.kind === "531") {
      out.push({ kind: "531", lift: d.lift, name });
      continue;
    }
    if (!whole(d.reps, 100)) return `Reps for ${name} should be a whole number from 1 to 100.`;
    if (!whole(d.sets, 20)) return `Sets for ${name} should be a whole number from 1 to 20.`;
    const weight = d.weight.trim() === "" ? 0 : parseFloat(d.weight);
    if (!(weight >= 0 && weight < 1000)) return `Check the weight for ${name}.`;
    const item: FixedItem = { kind: "fixed", name, reps: +d.reps, sets: +d.sets, weight };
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
                  {d.kind === "531" ? (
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
              </li>
            );
          })}
        </ol>

        <div className="edit-add">
          <button
            type="button"
            className="secondary"
            disabled={full}
            onClick={() => add({ key: crypto.randomUUID(), kind: "fixed", name: "", reps: "10", sets: "3", weight: "" })}
          >
            Add exercise
          </button>
          <button
            type="button"
            className="secondary"
            disabled={full || unusedLifts.length === 0}
            onClick={() => add({ key: crypto.randomUUID(), kind: "531", lift: unusedLifts[0] })}
          >
            Add 5/3/1 lift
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
