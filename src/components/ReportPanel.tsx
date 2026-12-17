import { useMemo, useState } from "react";
import { loggedCycles, type Programme, type TrainingMaxes } from "../lib/programme";
import type { TrendModel } from "../lib/regression";
import { saveFile, SaveFileError } from "../lib/saveFile";
import { KEYS, readLocal } from "../lib/storage";
import type { Entry } from "../lib/types";

interface Props {
  entries: Entry[];
  maxes: TrainingMaxes;
  cycle: number;
  programme: Programme;
  toast: (message: string) => void;
}

/** Download a PDF of one cycle: charts, every set and rep, and the notes made on each exercise. */
export function ReportPanel({ entries, maxes, cycle, programme, toast }: Props) {
  const cycles = useMemo(() => loggedCycles(entries), [entries]);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = picked !== null && cycles.includes(picked) ? picked : cycles[0];

  async function download() {
    if (selected === undefined) return;
    setBusy(true);
    try {
      const { buildCycleReport, reportFileName } = await import("../lib/cycleReport");
      // The trend line last picked on a chart
      const trend = readLocal<TrendModel>(KEYS.trendModel, "linear");
      const blob = await buildCycleReport({ entries, cycle: selected, currentCycle: cycle, maxes, programme, trend });
      if (await saveFile(blob, reportFileName(selected))) toast(`Cycle ${selected} report ready`);
    } catch (err) {
      toast(err instanceof SaveFileError ? err.message : "Couldn't create the report. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel export">
      <div>
        <h2>Cycle report</h2>
        <p className="hint">
          {cycles.length
            ? "A PDF of one cycle: progression charts with the trend line you picked on the charts, every set and rep, and the notes you made."
            : "Log a session from the Programme tab to get a PDF report of your cycle."}
        </p>
      </div>
      {cycles.length > 1 && (
        <label htmlFor="report-cycle">
          Cycle
          <select id="report-cycle" value={selected} onChange={(e) => setPicked(Number(e.target.value))}>
            {cycles.map((c) => (
              <option key={c} value={c}>
                Cycle {c}
                {c === cycle ? " (current)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" className="secondary" onClick={download} disabled={busy || !cycles.length}>
        {busy ? "Preparing…" : selected !== undefined ? `Download cycle ${selected} PDF` : "Download PDF"}
      </button>
    </div>
  );
}
