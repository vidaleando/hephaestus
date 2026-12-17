import { fmtDuration } from "../lib/lifting";
import type { RestTimer as Timer } from "../lib/useRestTimer";

interface Props {
  timer: Timer;
  /** Rests logged for this exercise so far, in seconds. */
  rests: number[];
  onChange: (rests: number[]) => void;
}

/** Stopwatch for the rest between sets; each rest logged is saved with the exercise. */
export function RestTimer({ timer, rests, onChange }: Props) {
  function log() {
    const seconds = timer.stop();
    if (seconds > 0) onChange([...rests, seconds].slice(0, 50));
  }

  return (
    <div className="rest" data-running={timer.running || undefined}>
      <div className="rest-head">
        <span className="rest-label">Rest</span>
        <span className="rest-time" role="timer" aria-live="off">
          {fmtDuration(timer.elapsed)}
        </span>
        {timer.running ? (
          <div className="rest-actions">
            <button type="button" className="rest-cancel" onClick={timer.cancel}>
              Discard
            </button>
            <button type="button" className="rest-go" onClick={log}>
              Log rest
            </button>
          </div>
        ) : (
          <button type="button" className="rest-go" onClick={timer.start}>
            Start rest
          </button>
        )}
      </div>
      {rests.length > 0 && (
        <ol className="rest-list" aria-label="Rests logged">
          {rests.map((r, i) => (
            <li key={i}>
              <span>
                Rest {i + 1} · <b>{fmtDuration(r)}</b>
              </span>
              <button
                type="button"
                aria-label={`Remove rest ${i + 1}`}
                onClick={() => onChange(rests.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
