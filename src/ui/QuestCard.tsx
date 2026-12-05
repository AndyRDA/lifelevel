import { getStreakHealth, type ActiveTimer, type Habit, type LockedQuest } from "../game";
import { getElapsedMs, getRemainingMs } from "../proof/timer";
import {
  QUEST_KIND_LABELS,
  QUEST_STATUS_LABELS,
  STREAK_HEALTH_LABELS,
  formatClock,
  formatQuestProgress,
  formatTarget,
  formatWeightWithExp,
} from "./format";
import { useNow } from "./hooks";

function TimerTag({ timer, quest }: { timer: ActiveTimer; quest: LockedQuest }) {
  const now = useNow(1000);
  const reached = getRemainingMs(timer, quest, now) === 0;
  return (
    <span className={`ll-tag ll-mono ${reached ? "ll-tag--sage" : "ll-tag--amber"}`}>
      Timer {formatClock(getElapsedMs(timer, now))}
    </span>
  );
}

function reportLabel(quest: LockedQuest, hasTimer: boolean): string {
  if (hasTimer) return "Open Running Timer";
  if (quest.status === "partial") return "Continue Report";
  if (quest.measure === "checkin") return "Report Check-in";
  if (quest.measure === "duration") return "Start Timer / Report";
  return "Report Progress";
}

interface QuestCardProps {
  quest: LockedQuest;
  habit: Habit | undefined;
  timer: ActiveTimer | undefined;
  pulseStreak?: boolean;
  onOpenReport: (questId: string) => void;
}

export function QuestCard({ quest, habit, timer, pulseStreak = false, onOpenReport }: QuestCardProps) {
  const isCleared = quest.status === "cleared";
  const health = habit ? getStreakHealth(habit.streak) : null;
  const kindClass =
    quest.kind === "recovery" ? " ll-quest-card--recovery" : quest.kind === "step_down" ? " ll-quest-card--stepdown" : "";

  if (isCleared) {
    const canLogMore = quest.measure === "count" || quest.measure === "duration";
    return (
      <li className="ll-quest-card ll-quest-card--sealed" aria-label={`${quest.habitName} sealed`}>
        <div className="ll-sealed-row">
          <span className="ll-seal-mark" aria-hidden="true">
            ✓
          </span>
          <div className="ll-sealed-main">
            <h3 className="ll-quest-name">{quest.habitName}</h3>
            <span className="ll-sealed-meta ll-mono">
              {formatQuestProgress(quest)} · +{quest.expAwarded} EXP
            </span>
          </div>
          {habit && health && (
            <span
              className={`ll-streak-badge ll-streak-badge--${health}${pulseStreak ? " is-pulsing" : ""}`}
            >
              Streak {habit.streak.current}d
            </span>
          )}
        </div>
        {canLogMore && (
          <div className="ll-quest-actions">
            <button
              type="button"
              className="ll-btn ll-btn--ghost ll-btn--full ll-btn--sm"
              onClick={() => onOpenReport(quest.id)}
            >
              Log Extra
            </button>
          </div>
        )}
      </li>
    );
  }

  return (
    <li className={`ll-quest-card ll-quest-card--${quest.status}${kindClass}`}>
      <div className="ll-quest-top">
        <div className="ll-quest-tags">
          {quest.kind !== "standard" && (
            <span className={`ll-tag ll-mono ${quest.kind === "recovery" ? "ll-tag--amber" : "ll-tag--ember"}`}>
              {QUEST_KIND_LABELS[quest.kind]}
            </span>
          )}
          {timer && <TimerTag timer={timer} quest={quest} />}
        </div>
        <span className={`ll-status-pill ll-mono ll-status-pill--${quest.status}`}>
          {QUEST_STATUS_LABELS[quest.status]}
        </span>
      </div>

      <div className="ll-quest-main">
        <h3 className="ll-quest-name">{quest.habitName}</h3>
        <div className="ll-quest-target-row ll-mono">
          <span className="ll-quest-target">{formatTarget(quest.target, quest.measure, quest.unit)}</span>
          {quest.baseTarget !== quest.target && <span className="ll-quest-base">(base {quest.baseTarget})</span>}
        </div>
      </div>

      <div className="ll-quest-meta-row ll-mono">
        <span>{formatWeightWithExp(quest.weight)}</span>
        {habit && health && (
          <span
            className={`ll-streak-badge ll-streak-badge--${health}${pulseStreak ? " is-pulsing" : ""}`}
          >
            Streak {habit.streak.current}d{health !== "intact" ? ` · ${STREAK_HEALTH_LABELS[health]}` : ""}
          </span>
        )}
      </div>

      {quest.status === "partial" && (
        <div className="ll-quest-progress-strip ll-mono">
          <span>{formatQuestProgress(quest)}</span>
          <span>+{quest.expAwarded} EXP so far</span>
        </div>
      )}

      <div className="ll-quest-actions">
        <button
          type="button"
          className={`ll-btn ll-btn--full ${quest.status === "partial" && !timer ? "ll-btn--secondary" : "ll-btn--primary"}`}
          onClick={() => onOpenReport(quest.id)}
        >
          {reportLabel(quest, Boolean(timer))}
        </button>
      </div>
    </li>
  );
}
