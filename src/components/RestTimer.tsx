import { useEffect, useRef } from "react";
import { fmtDuration } from "../lib/lifting";
import { restAlert } from "../lib/restAlert";
import { KEYS } from "../lib/storage";
import { usePersistentState } from "../lib/usePersistentState";
import type { RestTimer as Timer } from "../lib/useRestTimer";

interface Props {
  timer: Timer;
  /** Rests logged for this exercise so far, in seconds. */
  rests: number[];
  onChange: (rests: number[]) => void;
}

/** Rest lengths to be alerted after, in seconds; 0 is off. */
const TARGETS = [0, 60, 90, 120, 150, 180, 240, 300];

/**
 * Stopwatch for the rest between sets; each rest logged is saved with the exercise. Beeps and
 * buzzes when the rest reaches the chosen length.
 */
export function RestTimer({ timer, rests, onChange }: Props) {
  const [target, setTarget] = usePersistentState(KEYS.restTarget, 180);
  const done = timer.running && target > 0 && timer.elapsed >= target;

  // Alert as the rest crosses the target here, not when reopening one that's long past it
  const prev = useRef(timer.elapsed);
  useEffect(() => {
    if (timer.running && target > 0 && prev.current < target && timer.elapsed >= target && timer.elapsed < target + 5) {
      restAlert();
    }
    prev.current = timer.elapsed;
  }, [timer.running, timer.elapsed, target]);

  function log() {
    const seconds = timer.stop();
    if (seconds > 0) onChange([...rests, seconds].slice(0, 50));
  }

  return (
    <div className="rest" data-running={timer.running || undefined} data-done={done || undefined}>
      <div className="rest-head">
        <span className="rest-label">Rest</span>
        <span className="rest-time" role="timer" aria-live="off">
          {fmtDuration(timer.elapsed)}
        </span>
        {done && <span className="rest-up">Rest's up</span>}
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
      <label className="rest-target" htmlFor="rest-target">
        Alert after
        <select id="rest-target" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
          {TARGETS.map((t) => (
            <option key={t} value={t}>
              {t ? fmtDuration(t) : "Off"}
            </option>
          ))}
        </select>
      </label>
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
