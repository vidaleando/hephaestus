import { useRef, useState, type ChangeEvent } from "react";
import { buildBackup, backupFileName, parseBackup, planRestore, type Backup, type RestorePlan } from "../lib/backup";
import { niceDate } from "../lib/lifting";
import type { Programme, TrainingMaxes } from "../lib/programme";
import { saveFile, SaveFileError } from "../lib/saveFile";
import type { Bodyweight, Entry } from "../lib/types";
import type { Cycle, Goals } from "../lib/useTrainingMaxes";

interface Props {
  entries: Entry[];
  weights: Bodyweight[];
  maxes: TrainingMaxes;
  cycle: Cycle;
  programme: Programme;
  goals: Goals;
  /** Add the plan's rows, and replace maxes, cycle and programme with `settings` when given. */
  onRestore: (plan: RestorePlan, settings: Backup | null) => Promise<boolean>;
  toast: (message: string) => void;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Download everything as a JSON file, and restore from one. */
export function BackupPanel({ entries, weights, maxes, cycle, programme, goals, onRestore, toast }: Props) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ backup: Backup; plan: RestorePlan; skipped: number } | null>(null);
  const [replace, setReplace] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function download() {
    setBusy(true);
    try {
      const blob = buildBackup({ entries, bodyweights: weights, maxes, cycle, programme, goals });
      if (await saveFile(blob, backupFileName())) toast("Backup ready");
    } catch (err) {
      toast(err instanceof SaveFileError ? err.message : "Couldn't create the backup. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function pick(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    if (file.size > 20_000_000) {
      toast("That file is too big to be a Hephaestus backup.");
      return;
    }
    const parsed = parseBackup(await file.text());
    if (typeof parsed === "string") {
      toast(parsed);
      return;
    }
    setReplace(false);
    setPending({ ...parsed, plan: planRestore(parsed.backup, entries, weights) });
  }

  async function restore() {
    if (!pending) return;
    setBusy(true);
    const ok = await onRestore(pending.plan, replace ? pending.backup : null);
    setBusy(false);
    if (ok) setPending(null);
  }

  const plan = pending?.plan;
  const adds = plan ? plan.entries.length + plan.bodyweights.length : 0;

  return (
    <div className="panel backup">
      <div>
        <h2>Backup</h2>
        <p className="hint">
          Everything you've entered in one file: workouts, weigh-ins, maxes, goals, cycle and programme. Restore it on any device,
          signed in or not.
        </p>
      </div>
      {pending && plan ? (
        <div className="restore">
          <p>
            Backup{pending.backup.exported_at && ` from ${niceDate(pending.backup.exported_at.slice(0, 10), { day: "numeric", month: "long", year: "numeric" })}`}
            :{" "}
            {adds === 0
              ? "everything in it is already here."
              : `adds ${count(plan.entries.length, "exercise", "exercises")} and ${count(plan.bodyweights.length, "weigh-in", "weigh-ins")}.`}
            {plan.existing > 0 && adds > 0 && ` ${count(plan.existing, "row is", "rows are")} already here and stay as they are.`}
            {pending.skipped > 0 && ` ${count(pending.skipped, "damaged row", "damaged rows")} will be left out.`}
          </p>
          <label className="check">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Also replace my 1-rep maxes, goals, cycle (now cycle {cycle.number}) and programme with the backup's (cycle{" "}
            {pending.backup.cycle.number})
          </label>
          <div className="restore-actions">
            <button type="button" className="secondary" onClick={() => setPending(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="primary" onClick={restore} disabled={busy || (adds === 0 && !replace)}>
              {busy ? "Restoring…" : "Restore"}
            </button>
          </div>
        </div>
      ) : (
        <div className="backup-actions">
          <button type="button" className="secondary" onClick={download} disabled={busy}>
            Download backup
          </button>
          <button type="button" className="secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
            Restore from a backup
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Backup file"
            onChange={pick}
          />
        </div>
      )}
    </div>
  );
}
