import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, getFullClearExp, getWeekKey, type DayKey, type LockedQuest, type Profile } from "../game";
import { DawnCountdown } from "./DawnCountdown";
import { ErrorAlert } from "./controls";
import { QUEST_STATUS_LABELS, formatDayHeading, formatQuestNotice, formatTarget } from "./format";
import { useAsyncAction } from "./hooks";
import { HunterVaultMenu } from "./HunterVaultMenu";
import { QuestCard } from "./QuestCard";
import type { SessionNotice } from "./session";
import type { LifeLevelView } from "./useLifeLevel";

export interface CelebrationPulse {
  id: string;
  questId: string;
  expDelta: number;
  streakAdvanced: boolean;
}

interface StatusWindowProps {
  profile: Profile;
  dayKey: DayKey;
  view: LifeLevelView;
  notices: SessionNotice[];
  celebration: CelebrationPulse | null;
  onCelebrationDone: () => void;
  onOpenReport: (questId: string) => void;
  onRecall: (questId: string) => Promise<void>;
  onDismissNotice: (id: number) => void;
  onOpenLoadout: () => void;
  onExportBackup: () => Promise<{ filename: string; json: string }>;
  onImportBackup: (json: string) => Promise<void>;
}

function sortTodayQuests(quests: LockedQuest[]): LockedQuest[] {
  return [...quests].sort((a, b) => {
    const rank = (status: LockedQuest["status"]) => (status === "cleared" ? 1 : 0);
    return rank(a.status) - rank(b.status);
  });
}

export function StatusWindow({
  profile,
  dayKey,
  view,
  notices,
  celebration,
  onCelebrationDone,
  onOpenReport,
  onRecall,
  onDismissNotice,
  onOpenLoadout,
  onExportBackup,
  onImportBackup,
}: StatusWindowProps) {
  const { rankProgress, stats, todayQuests, habitsById, timersByQuestId, daySatisfied, recallableQuests } = view;
  const recall = useAsyncAction();
  const clearedCount = todayQuests.filter((quest) => quest.status === "cleared").length;
  const progressPercent = Math.round(rankProgress.progress * 100);
  const orderedQuests = useMemo(() => sortTodayQuests(todayQuests), [todayQuests]);
  const systemNotices = [
    ...new Set(
      todayQuests
        .map((quest) => formatQuestNotice(quest, habitsById.get(quest.habitId)))
        .filter((notice) => notice !== null),
    ),
  ];

  const [flourish, setFlourish] = useState(false);
  const wasSatisfied = useRef(daySatisfied);
  const flourishDay = useRef<DayKey | null>(daySatisfied ? dayKey : null);

  useEffect(() => {
    if (dayKey !== flourishDay.current && !daySatisfied) {
      flourishDay.current = null;
    }
    if (daySatisfied && !wasSatisfied.current && flourishDay.current !== dayKey) {
      flourishDay.current = dayKey;
      setFlourish(true);
      const timer = window.setTimeout(() => setFlourish(false), 1600);
      wasSatisfied.current = true;
      return () => window.clearTimeout(timer);
    }
    wasSatisfied.current = daySatisfied;
  }, [daySatisfied, dayKey]);

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(onCelebrationDone, 1400);
    return () => window.clearTimeout(timer);
  }, [celebration, onCelebrationDone]);

  return (
    <div className="ll-view-stack">
      <section className="ll-card ll-status-hero" aria-label="Hunter Status">
        <div className="ll-hero-top">
          <div className="ll-identity-block">
            <p className="ll-kicker">STATUS WINDOW</p>
            <HunterVaultMenu
              hunterName={profile.name}
              onExportBackup={onExportBackup}
              onImportBackup={onImportBackup}
            />
            <p className="ll-day-meta ll-mono">
              {formatDayHeading(dayKey)} &middot; {dayKey}
            </p>
          </div>
          <div
            className={`ll-rank-crest${flourish ? " is-flourishing" : ""}`}
            aria-label={`Rank ${rankProgress.current.code} ${rankProgress.current.title}`}
          >
            <span className="ll-rank-code ll-mono">{rankProgress.current.code}</span>
            <span className="ll-rank-title">{rankProgress.current.title}</span>
          </div>
        </div>

        <div className="ll-exp-block ll-exp-block--live">
          <div className="ll-exp-row">
            <span className="ll-exp-total ll-mono">{rankProgress.lifetimeExp.toLocaleString()} EXP</span>
            <span className="ll-exp-next ll-mono">
              {rankProgress.next
                ? `${rankProgress.expToNextRank.toLocaleString()} to ${rankProgress.next.code} ${rankProgress.next.title}`
                : "APEX RANK"}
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
            <div className="ll-bar-fill" style={{ width: `${progressPercent}%` }} />
          </div>
          <div className="ll-exp-foot ll-mono">
            <span>
              {rankProgress.next
                ? `${rankProgress.expIntoRank.toLocaleString()} / ${(rankProgress.next.minExp - rankProgress.current.minExp).toLocaleString()} in Rank ${rankProgress.current.code}`
                : "Rank S Sovereign attained"}
            </span>
            <span>{progressPercent}%</span>
          </div>
          {celebration && celebration.expDelta > 0 && (
            <span key={celebration.id} className="ll-exp-float ll-mono" aria-hidden="true">
              +{celebration.expDelta} EXP
            </span>
          )}
        </div>

        <div className="ll-stats-grid" aria-label="Mirrored stats">
          {(
            [
              ["BODY", stats.body, "physical"],
              ["FOCUS", stats.focus, "duration"],
              ["WILL", stats.will, "streaks"],
            ] as const
          ).map(([label, value, sub]) => (
            <div key={label} className="ll-stat-cell">
              <span className="ll-stat-label">{label}</span>
              <span className="ll-stat-value ll-mono">{value}</span>
              <span className="ll-stat-sub">{sub}</span>
            </div>
          ))}
        </div>
      </section>

      {(systemNotices.length > 0 || notices.length > 0) && (
        <section className="ll-notices-stack" aria-label="System Notices">
          {systemNotices.map((notice) => (
            <div key={notice} className="ll-notice ll-notice--system" role="status">
              <span className="ll-notice-prefix ll-mono">SYSTEM</span>
              <p className="ll-notice-text">{notice}</p>
            </div>
          ))}
          {notices.map((notice) => (
            <div key={notice.id} className={`ll-notice ll-notice--${notice.tone}`} role="status">
              <p className="ll-notice-text">{notice.message}</p>
              <button
                type="button"
                className="ll-notice-dismiss"
                onClick={() => onDismissNotice(notice.id)}
                aria-label="Dismiss notice"
              >
                &times;
              </button>
            </div>
          ))}
        </section>
      )}

      {recallableQuests.length > 0 && (
        <section className="ll-card ll-recall-card" aria-labelledby="recall-heading">
          <div className="ll-recall-head">
            <div>
              <p className="ll-kicker">WEEKLY RECALL &middot; 1 / WEEK</p>
              <h2 id="recall-heading" className="ll-card-title">
                Unfinished quest from yesterday ({addDays(dayKey, -1)})
              </h2>
            </div>
            <span className="ll-tag ll-tag--amber ll-mono">{getWeekKey(dayKey)}</span>
          </div>
          <p className="ll-subcopy">
            Did the work yesterday and forgot to report? Spend this week&apos;s single Recall to seal one
            quest, claim its remaining EXP, and mend the fracture.
          </p>
          <ul className="ll-plain-list">
            {recallableQuests.map((quest) => (
              <li key={quest.id} className="ll-row-item">
                <div className="ll-recall-item-info">
                  <span className="ll-recall-item-name">{quest.habitName}</span>
                  <span className="ll-recall-item-meta ll-mono">
                    {QUEST_STATUS_LABELS[quest.status]} &middot; {formatTarget(quest.target, quest.measure, quest.unit)}{" "}
                    &middot; +{getFullClearExp(quest.weight) - quest.expAwarded} EXP
                  </span>
                </div>
                <button
                  type="button"
                  className="ll-btn ll-btn--secondary ll-btn--sm"
                  disabled={recall.busy}
                  onClick={() => void recall.run(() => onRecall(quest.id))}
                >
                  {recall.busy ? "Applying..." : "Apply Recall"}
                </button>
              </li>
            ))}
          </ul>
          <ErrorAlert message={recall.error} />
        </section>
      )}

      {daySatisfied && (
        <section
          className={`ll-card ll-satisfied-card${flourish ? " is-flourishing" : ""}`}
          aria-label="Day Complete"
          role="status"
        >
          <p className="ll-kicker">ALL QUESTS CLEARED</p>
          <h2 className="ll-satisfied-title">The System is satisfied.</h2>
          <p className="ll-subcopy">
            Every locked quest for today is sealed. There is nothing left to grind — rest until the next dawn.
          </p>
          <div className="ll-dawn-box">
            <span className="ll-dawn-label">NEXT DAWN (04:00 LOCAL)</span>
            <DawnCountdown className="ll-dawn-clock ll-mono" />
          </div>
        </section>
      )}

      <section className="ll-quests-section" aria-labelledby="today-quests-heading">
        <div className="ll-section-header">
          <div>
            <p className="ll-kicker">TODAY&apos;S QUESTS &middot; LOCKED</p>
            <h2 id="today-quests-heading" className="ll-section-title">
              Daily Loadout
            </h2>
          </div>
          <span className="ll-slot-counter ll-mono">
            {clearedCount} / {todayQuests.length} CLEARED
          </span>
        </div>

        {todayQuests.length === 0 ? (
          <div className="ll-card ll-empty-card">
            <p className="ll-card-title">No active habits in loadout</p>
            <p className="ll-subcopy">Register up to three habits in Loadout so the System can lock daily quests.</p>
            <button type="button" className="ll-btn ll-btn--primary" onClick={onOpenLoadout}>
              Open Loadout
            </button>
          </div>
        ) : (
          <ul className="ll-plain-list ll-quest-list">
            {orderedQuests.map((quest) => (
              <QuestCard
                key={quest.id}
                quest={quest}
                habit={habitsById.get(quest.habitId)}
                timer={timersByQuestId.get(quest.id)}
                pulseStreak={Boolean(
                  celebration && celebration.questId === quest.id && celebration.streakAdvanced,
                )}
                onOpenReport={onOpenReport}
              />
            ))}
          </ul>
        )}

        {!daySatisfied && todayQuests.length > 0 && (
          <p className="ll-dawn-footnote ll-mono">
            Next dawn at 04:00 local (<DawnCountdown />)
          </p>
        )}
      </section>
    </div>
  );
}
