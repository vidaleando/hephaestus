import type { RecordKind } from "../lib/lifting";
import type { Programme, TrainingMaxes } from "../lib/programme";
import { KEYS } from "../lib/storage";
import type { Bodyweight, Entry, Unit } from "../lib/types";
import { usePersistentState } from "../lib/usePersistentState";
import type { Backup, RestorePlan } from "../lib/backup";
import type { Cycle, Goals } from "../lib/useTrainingMaxes";
import { BackupPanel } from "./BackupPanel";
import { CalendarView } from "./CalendarView";
import { ExerciseProgress } from "./ExerciseProgress";
import { ExportPanel } from "./ExportPanel";
import { MainLiftProgress } from "./MainLiftProgress";
import { ReportPanel } from "./ReportPanel";
import { RestAnalysis } from "./RestAnalysis";
import { Segmented } from "./Segmented";

type Mode = "531" | "calendar" | "exercises" | "rest";

const MODES = [
  { value: "531" as Mode, label: "5/3/1" },
  { value: "calendar" as Mode, label: "Calendar" },
  { value: "exercises" as Mode, label: "Exercises" },
  { value: "rest" as Mode, label: "Rest" },
];

interface Props {
  entries: Entry[];
  unit: Unit;
  maxes: TrainingMaxes;
  cycle: Cycle;
  programme: Programme;
  weights: Bodyweight[];
  prs: Map<string, RecordKind[]>;
  onRemove: (id: string) => void;
  goals: Goals;
  onSaveGoal: (key: string, value: number | null) => Promise<boolean>;
  onRestore: (plan: RestorePlan, settings: Backup | null) => Promise<boolean>;
  toast: (message: string) => void;
}

export function ProgressView({
  entries,
  unit,
  maxes,
  cycle: cycleState,
  programme,
  weights,
  prs,
  onRemove,
  goals,
  onSaveGoal,
  onRestore,
  toast,
}: Props) {
  const cycle = cycleState.number;
  const [mode, setMode] = usePersistentState<Mode>(KEYS.progressMode, "531");
  return (
    <section className="view">
      <Segmented label="Show" hideLabel options={MODES} value={mode} onChange={setMode} />
      {mode === "531" ? (
        <MainLiftProgress
          entries={entries}
          maxes={maxes}
          cycle={cycle}
          weights={weights}
          goals={goals}
          onSaveGoal={onSaveGoal}
        />
      ) : mode === "calendar" ? (
        <CalendarView
          entries={entries}
          weights={weights}
          unit={unit}
          programme={programme}
          prs={prs}
          onRemove={onRemove}
        />
      ) : mode === "rest" ? (
        <RestAnalysis entries={entries} />
      ) : (
        <ExerciseProgress entries={entries} unit={unit} goals={goals} onSaveGoal={onSaveGoal} />
      )}
      <ReportPanel entries={entries} maxes={maxes} cycle={cycle} programme={programme} toast={toast} />
      <ExportPanel
        entries={entries}
        maxes={maxes}
        cycle={cycle}
        programme={programme}
        weights={weights}
        unit={unit}
        toast={toast}
      />
      <BackupPanel
        entries={entries}
        weights={weights}
        maxes={maxes}
        cycle={cycleState}
        programme={programme}
        goals={goals}
        onRestore={onRestore}
        toast={toast}
      />
    </section>
  );
}
