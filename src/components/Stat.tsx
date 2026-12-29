export function Stat({ label, value, unit, compact }: { label: string; value: string; unit?: string; compact?: boolean }) {
  return (
    <div className={compact ? "stat compact" : "stat"}>
      <div className="k">{label}</div>
      <div className="v">
        {value}
        {unit && <small>{unit}</small>}
      </div>
    </div>
  );
}
