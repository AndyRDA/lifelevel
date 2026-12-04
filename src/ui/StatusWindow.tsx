import { useState } from "react";
import {
  getFullClearExp,
  type DawnInfo,
  type DayKey,
  type Habit,
  type LockedQuest,
  type MirroredStats,
  type Profile,
  type RankProgress,
  type RecallEligibility,
} from "../game";
import {
  formatDurationClock,
  getElapsedMs,
  isTimerTargetReached,
  type ActiveTimer,
} from "../proof";
import {
  formatDawnCountdown,
  formatDayHeading,
  formatProofSourceLabel,
  formatQuestKindLabel,
  formatQuestProgress,
  formatQuestStatusLabel,
  formatStreakHealthLabel,
  formatTarget,
  formatWeightWithExp,
} from "./format";
import type { SessionNotice } from "./useLifeLevel";

export interface StatusWindowProps {
  profile: Profile;
  rankProgress: RankProgress;
  mirroredStats: MirroredStats;
  todayDayKey: DayKey;
  dawnInfo: DawnInfo;
  activeTodayQuests: LockedQuest[];
  habitsById: ReadonlyMap<string, Habit>;
  activeTimersByQuestId: ReadonlyMap<string, ActiveTimer>;
  daySatisfied: boolean;
  systemNotices: string[];
  sessionNotices: SessionNotice[];
  recallEligibility: RecallEligibility | null;
  recallEligibleQuests: LockedQuest[];
  now: Date;
  onOpenReport: (quest: LockedQuest) => void;
  onApplyRecall: (questId: string) => Promise<void>;
  onDismissSessionNotice: (id: string) => void;
  onNavigateToLoadout: () => void;
}

export function StatusWindow({
  profile,
  rankProgress,
  mirroredStats,
  todayDayKey,
  dawnInfo,
  activeTodayQuests,
  habitsById,
  activeTimersByQuestId,
  daySatisfied,
  systemNotices,
  sessionNotices,
  recallEligibility,
  recallEligibleQuests,
  now,
  onOpenReport,
  onApplyRecall,
  onDismissSessionNotice,
  onNavigateToLoadout,
}: StatusWindowProps) {
  const [recallingId, setRecallingId] = useState<string | null>(null);
  const [recallError, setRecallError] = useState<string | null>(null);

  const clearedCount = activeTodayQuests.filter(
    (quest) => quest.status === "cleared",
  ).length;
  const totalCount = activeTodayQuests.length;

  const handleRecallClick = async (questId: string) => {
    setRecallError(null);
    setRecallingId(questId);
    try {
      await onApplyRecall(questId);
    } catch (err) {
      setRecallError(
        err instanceof Error ? err.message : "Could not apply Weekly Recall.",
      );
    } finally {
      setRecallingId(null);
    }
  };

  const progressPercent = Math.round(rankProgress.progress * 100);
  const rankSpan = rankProgress.next
    ? rankProgress.next.minExp - rankProgress.current.minExp
    : null;

  return (
    <div className="ll-view-stack">
      {/* Hunter Identity & Rank Panel */}
      <section className="ll-card ll-status-hero" aria-label="Hunter Status">
        <div className="ll-hero-top">
          <div className="ll-identity-block">
            <p className="ll-kicker">STATUS WINDOW</p>
            <h1 className="ll-hunter-name">{profile.name}</h1>
            <p className="ll-day-meta ll-mono">
              {formatDayHeading(todayDayKey)} &middot; {todayDayKey}
            </p>
          </div>

          <div
            className="ll-rank-crest"
            aria-label={`Rank ${rankProgress.current.code} ${rankProgress.current.title}`}
          >
            <span className="ll-rank-code ll-mono">{rankProgress.current.code}</span>
            <span className="ll-rank-title">{rankProgress.current.title}</span>
          </div>
        </div>

        {/* EXP Progress Bar */}
        <div className="ll-exp-block">
          <div className="ll-exp-row">
            <span className="ll-exp-total ll-mono">
              {rankProgress.lifetimeExp.toLocaleString()} EXP
            </span>
            <span className="ll-exp-next ll-mono">
              {rankProgress.next ? (
                <>
                  {rankProgress.expToNextRank.toLocaleString()} to {rankProgress.next.code}{" "}
                  {rankProgress.next.title}
                </>
              ) : (
                "APEX RANK"
              )}
            </span>
          </div>

          <div
            className="ll-bar-track"
            role="progressbar"
            aria-label="Progress to next rank"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <div
              className="ll-bar-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="ll-exp-foot ll-mono">
            {rankProgress.next && rankSpan !== null ? (
              <span>
                {rankProgress.expIntoRank.toLocaleString()} / {rankSpan.toLocaleString()} in Rank{" "}
                {rankProgress.current.code}
              </span>
            ) : (
              <span>Rank S Sovereign attained</span>
            )}
            <span>{progressPercent}%</span>
          </div>
        </div>

        {/* Mirrored Stats: Body / Focus / Will */}
        <div className="ll-stats-grid" aria-label="Mirrored stats">
          <div className="ll-stat-cell">
            <span className="ll-stat-label">BODY</span>
            <span className="ll-stat-value ll-mono">{mirroredStats.body}</span>
            <span className="ll-stat-sub">physical</span>
          </div>
          <div className="ll-stat-cell">
            <span className="ll-stat-label">FOCUS</span>
            <span className="ll-stat-value ll-mono">{mirroredStats.focus}</span>
            <span className="ll-stat-sub">duration</span>
          </div>
          <div className="ll-stat-cell">
            <span className="ll-stat-label">WILL</span>
            <span className="ll-stat-value ll-mono">{mirroredStats.will}</span>
            <span className="ll-stat-sub">streaks</span>
          </div>
        </div>
      </section>

      {/* Active System & Session Notices */}
      {(systemNotices.length > 0 || sessionNotices.length > 0) && (
        <section className="ll-notices-stack" aria-label="System Notices">
          {systemNotices.map((notice) => (
            <div key={notice} className="ll-notice ll-notice--system" role="status">
              <span className="ll-notice-prefix ll-mono">SYSTEM</span>
              <p className="ll-notice-text">{notice}</p>
            </div>
          ))}

          {sessionNotices.map((item) => (
            <div
              key={item.id}
              className={`ll-notice ll-notice--${item.tone}`}
              role="status"
            >
              <p className="ll-notice-text">{item.message}</p>
              <button
                type="button"
                className="ll-notice-dismiss"
                onClick={() => onDismissSessionNotice(item.id)}
                aria-label="Dismiss notice"
              >
                &times;
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Weekly Recall Banner (when eligible yesterday quest exists) */}
      {recallEligibility &&
        recallEligibility.availableThisWeek &&
        recallEligibleQuests.length > 0 && (
          <section className="ll-card ll-recall-card" aria-labelledby="recall-heading">
            <div className="ll-recall-head">
              <div>
                <p className="ll-kicker">WEEKLY RECALL &middot; 1 / WEEK</p>
                <h2 id="recall-heading" className="ll-card-title">
                  Unfinished quest from yesterday ({recallEligibility.yesterdayDayKey})
                </h2>
              </div>
              <span className="ll-tag ll-tag--amber ll-mono">
                {recallEligibility.weekKey}
              </span>
            </div>

            <p className="ll-subcopy">
              Did the work yesterday and forgot to report? Spend this week&apos;s single
              Recall to seal one quest, claim its remaining EXP, and mend the fracture.
            </p>

            <ul className="ll-recall-list">
              {recallEligibleQuests.map((quest) => {
                const remainingExp = Math.max(
                  0,
                  getFullClearExp(quest.weight) - quest.expAwarded,
                );
                return (
                  <li key={quest.id} className="ll-recall-item">
                    <div className="ll-recall-item-info">
                      <span className="ll-recall-item-name">{quest.habitName}</span>
                      <span className="ll-recall-item-meta ll-mono">
                        {formatQuestStatusLabel(quest.status)} &middot;{" "}
                        {formatTarget(quest.target, quest.measure, quest.unit)} &middot; +
                        {remainingExp} EXP
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ll-btn ll-btn--secondary ll-btn--sm"
                      disabled={recallingId !== null}
                      onClick={() => void handleRecallClick(quest.id)}
                    >
                      {recallingId === quest.id ? "Applying..." : "Apply Recall"}
                    </button>
                  </li>
                );
              })}
            </ul>
            {recallError && (
              <div className="ll-alert ll-alert--ember" role="alert">
                {recallError}
              </div>
            )}
          </section>
        )}

      {/* Calm Satisfied System State */}
      {daySatisfied && (
        <section
          className="ll-card ll-satisfied-card"
          aria-label="Day Complete"
          role="status"
        >
          <p className="ll-kicker">ALL QUESTS CLEARED</p>
          <h2 className="ll-satisfied-title">The System is satisfied.</h2>
          <p className="ll-subcopy">
            Every locked quest for today is sealed. There is nothing left to grind — rest
            until the next dawn.
          </p>
          <div className="ll-dawn-box">
            <span className="ll-dawn-label">NEXT DAWN (04:00 LOCAL)</span>
            <span className="ll-dawn-clock ll-mono">
              {formatDawnCountdown(dawnInfo.msUntilNextDawn)}
            </span>
          </div>
        </section>
      )}

      {/* Today's Locked Quests */}
      <section className="ll-quests-section" aria-labelledby="today-quests-heading">
        <div className="ll-section-header">
          <div>
            <p className="ll-kicker">TODAY&apos;S QUESTS &middot; LOCKED</p>
            <h2 id="today-quests-heading" className="ll-section-title">
              Daily Loadout
            </h2>
          </div>
          <span className="ll-slot-counter ll-mono">
            {clearedCount} / {totalCount} CLEARED
          </span>
        </div>

        {totalCount === 0 ? (
          <div className="ll-card ll-empty-card">
            <p className="ll-card-title">No active habits in loadout</p>
            <p className="ll-subcopy">
              Register up to three habits in Loadout so the System can lock daily quests.
            </p>
            <button
              type="button"
              className="ll-btn ll-btn--primary"
              onClick={onNavigateToLoadout}
            >
              Open Loadout
            </button>
          </div>
        ) : (
          <ul className="ll-quest-list">
            {activeTodayQuests.map((quest) => {
              const habit = habitsById.get(quest.habitId);
              const timer = activeTimersByQuestId.get(quest.id);
              const isCleared = quest.status === "cleared";
              const isPartial = quest.status === "partial";
              const fullExp = getFullClearExp(quest.weight);

              const timerElapsedMs = timer ? getElapsedMs(timer, now) : 0;
              const timerReached = timer ? isTimerTargetReached(timer, quest, now) : false;

              return (
                <li
                  key={quest.id}
                  className={`ll-quest-card ll-quest-card--${quest.status}${
                    quest.kind === "recovery" ? " ll-quest-card--recovery" : ""
                  }${quest.kind === "step_down" ? " ll-quest-card--stepdown" : ""}`}
                >
                  <div className="ll-quest-top">
                    <div className="ll-quest-tags">
                      {quest.kind !== "standard" && (
                        <span
                          className={`ll-tag ll-mono ${
                            quest.kind === "recovery"
                              ? "ll-tag--amber"
                              : "ll-tag--ember"
                          }`}
                        >
                          {formatQuestKindLabel(quest.kind)}
                        </span>
                      )}
                      {quest.physical && (
                        <span
                          className="ll-tag ll-tag--stone"
                          title="Physical habit — future camera/health proof slot"
                        >
                          Physical &middot; Proof Slot
                        </span>
                      )}
                      {timer && !isCleared && (
                        <span
                          className={`ll-tag ll-mono ${
                            timerReached ? "ll-tag--sage" : "ll-tag--amber"
                          }`}
                        >
                          Timer {formatDurationClock(timerElapsedMs)}
                        </span>
                      )}
                    </div>

                    <span
                      className={`ll-status-pill ll-mono ll-status-pill--${quest.status}`}
                    >
                      {formatQuestStatusLabel(quest.status)}
                    </span>
                  </div>

                  <div className="ll-quest-main">
                    <h3 className="ll-quest-name">{quest.habitName}</h3>
                    <div className="ll-quest-target-row ll-mono">
                      <span className="ll-quest-target">
                        {formatTarget(quest.target, quest.measure, quest.unit)}
                      </span>
                      {quest.kind !== "standard" && quest.baseTarget !== quest.target && (
                        <span className="ll-quest-base">
                          (base {quest.baseTarget})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ll-quest-meta-row ll-mono">
                    <span>{formatWeightWithExp(quest.weight)}</span>
                    {habit && (
                      <span
                        className={`ll-streak-badge ll-streak-badge--${habit.streak.health}`}
                      >
                        Streak {habit.streak.current}d
                        {habit.streak.health !== "intact"
                          ? ` · ${formatStreakHealthLabel(habit.streak.health)}`
                          : ""}
                      </span>
                    )}
                  </div>

                  {(isPartial || isCleared) && (
                    <div className="ll-quest-progress-strip ll-mono">
                      <span>{formatQuestProgress(quest)}</span>
                      <span>
                        +{quest.expAwarded} / {fullExp} EXP
                        {quest.proofSource
                          ? ` · ${formatProofSourceLabel(quest.proofSource)}`
                          : ""}
                      </span>
                    </div>
                  )}

                  {!isCleared && (
                    <div className="ll-quest-actions">
                      <button
                        type="button"
                        className={`ll-btn ll-btn--full ${
                          timer
                            ? "ll-btn--primary"
                            : isPartial
                              ? "ll-btn--secondary"
                              : "ll-btn--primary"
                        }`}
                        onClick={() => onOpenReport(quest)}
                      >
                        {timer
                          ? `Open Running Timer (${formatDurationClock(timerElapsedMs)})`
                          : isPartial
                            ? "Continue Report"
                            : quest.measure === "checkin"
                              ? "Report Check-in"
                              : quest.measure === "duration"
                                ? "Start Timer / Report"
                                : "Report Progress"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!daySatisfied && totalCount > 0 && (
          <p className="ll-dawn-footnote ll-mono">
            Next dawn at 04:00 local ({formatDawnCountdown(dawnInfo.msUntilNextDawn)})
          </p>
        )}
      </section>
    </div>
  );
}
