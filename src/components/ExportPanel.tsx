import { useState } from "react";
import type { Programme, TrainingMaxes } from "../lib/programme";
import { saveFile, SaveFileError } from "../lib/saveFile";
import type { Bodyweight, Entry, Unit } from "../lib/types";

interface Props {
  entries: Entry[];
  maxes: TrainingMaxes;
  cycle: number;
  programme: Programme;
  weights: Bodyweight[];
  unit: Unit;
  toast: (message: string) => void;
}

/** Download everything as an .xlsx in the layout of Brad's 5/3/1 spreadsheet. */
export function ExportPanel({ entries, maxes, cycle, programme, weights, unit, toast }: Props) {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const { buildWorkbook, exportFileName } = await import("../lib/exportWorkbook");
      const blob = await buildWorkbook({ entries, maxes, cycle, programme, weights, unit });
      if (await saveFile(blob, exportFileName())) toast("Excel file ready");
    } catch (err) {
      toast(err instanceof SaveFileError ? err.message : "Couldn't create the Excel file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function plain(kind: "workouts" | "body" | "calendar") {
    setBusy(true);
    try {
      const files = await import("../lib/exportFiles");
      const [blob, name] =
        kind === "workouts"
          ? [files.workoutsCsv(entries), files.exportName("workouts", "csv")]
          : kind === "body"
            ? [files.bodyweightCsv(weights), files.exportName("body weight", "csv")]
            : [files.trainingIcs(entries), files.exportName("training", "ics")];
      if (await saveFile(blob, name)) toast("File ready");
    } catch (err) {
      toast(err instanceof SaveFileError ? err.message : "Couldn't create the file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel export">
      <div>
        <h2>Export</h2>
        <p className="hint">
          Your current cycle, the programme, every + set, everything else you've logged, and your body weight, in the
          layout of Brad's 5/3/1.
        </p>
      </div>
      <button type="button" className="secondary" onClick={download} disabled={busy}>
        {busy ? "Preparing…" : "Download Excel file"}
      </button>
      <div>
        <h2>For other apps</h2>
        <p className="hint">
          CSV files open in any spreadsheet and can be imported by apps that take CSV. The calendar file adds each day you
          trained to Google, Apple or Outlook calendar.
        </p>
      </div>
      <div className="other-exports">
        <button type="button" className="secondary" disabled={busy} onClick={() => plain("workouts")}>
          Workouts CSV
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => plain("body")}>
          Body weight CSV
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => plain("calendar")}>
          Calendar (.ics)
        </button>
      </div>
    </div>
  );
}
