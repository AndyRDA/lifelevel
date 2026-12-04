import { previewReport, type ActiveTimer, type Habit, type LockedQuest } from "../../game";
import { getElapsedMinutes, getElapsedMs, getRemainingMs } from "../../proof/timer";
import { ErrorAlert } from "../controls";
import { formatClock } from "../format";
import { useNow, type AsyncAction } from "../hooks";
import { PreviewBox } from "./PreviewBox";

interface TimerPanelProps {
  quest: LockedQuest;
  habit: Habit;
  timer: ActiveTimer | null;
  action: AsyncAction;
  onStart: () => void;
  onStop: () => void;
  onDiscard: () => void;
  onClose: () => void;
}

function RunningTimer({ quest, habit, timer, action, onStop, onDiscard }: TimerPanelProps & { timer: ActiveTimer }) {
  const now = useNow(250);
  const elapsedMs = getElapsedMs(timer, now);
  const minutes = getElapsedMinutes(timer, now);
  const remainingMs = getRemainingMs(timer, quest, now);
  const reached = remainingMs === 0;
  const neededMs = Math.max(0, quest.target - quest.reportedAmount) * 60_000;
  const progressPct = neededMs > 0 ? Math.min(100, Math.round((elapsedMs / neededMs) * 100)) : 100;
  const outcome = previewReport(quest, habit, minutes, "increment");

  return (
    <>
      <div className="ll-timer-readout">
        <span className={`ll-tag ll-mono ${reached ? "ll-tag--sage" : "ll-tag--amber"}`}>
          {reached ? "TARGET REACHED" : "TIMER RUNNING"}
        </span>
        <span className="ll-timer-clock ll-mono">{formatClock(elapsedMs)}</span>
        <span className="ll-timer-caption ll-mono">
          {reached ? `Elapsed ${minutes} min · Ready to seal` : `Remaining ${formatClock(remainingMs)}`}
        </span>
      </div>

      <div
        className="ll-bar-track"
        role="progressbar"
        aria-label="Timer progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPct}
      >
        <div className="ll-bar-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {outcome ? (
        <PreviewBox quest={quest} outcome={outcome} verdictSuffix={`(${minutes} min)`} note="Recorded with proof source timer." />
      ) : (
        <div className="ll-inline-note">
          Under 1 full minute elapsed. Stopping now discards the timer without logging EXP.
        </div>
      )}

      <ErrorAlert message={action.error} />

      <div className="ll-form-actions">
        <button type="button" className="ll-btn ll-btn--ghost" onClick={onDiscard} disabled={action.busy}>
          Discard
        </button>
        <button type="button" className="ll-btn ll-btn--primary" onClick={onStop} disabled={action.busy}>
          {action.busy ? "Recording..." : minutes < 1 ? "Stop (< 1 min)" : `Stop & Record (${minutes} min)`}
        </button>
      </div>
    </>
  );
}

export function TimerPanel(props: TimerPanelProps) {
  const { quest, timer, action, onStart, onClose } = props;
  if (timer) {
    return (
      <div className="ll-duration-wrap">
        <RunningTimer {...props} timer={timer} />
      </div>
    );
  }

  const remainingMinutes = Math.max(0, quest.target - quest.reportedAmount);
  return (
    <div className="ll-duration-wrap">
      <div className="ll-timer-readout">
        <span className="ll-timer-clock ll-mono">{formatClock(remainingMinutes * 60_000)}</span>
        <span className="ll-timer-caption">
          {quest.reportedAmount > 0 ? `${remainingMinutes} min remaining to clear` : `${quest.target} min locked target`}
        </span>
      </div>
      <p className="ll-subcopy ll-center">
        Timer stores its start timestamp in local storage. Leaving or reloading the app keeps elapsed time accurate.
      </p>
      <ErrorAlert message={action.error} />
      <div className="ll-form-actions">
        <button type="button" className="ll-btn ll-btn--ghost" onClick={onClose} disabled={action.busy}>
          Close
        </button>
        <button type="button" className="ll-btn ll-btn--primary" onClick={onStart} disabled={action.busy}>
          {action.busy ? "Starting..." : "Start Timer"}
        </button>
      </div>
    </div>
  );
}
