import { useMemo, useState } from "react";
import {
  AwakeningView,
  HistoryBackupView,
  LoadoutView,
  ReportSheet,
  StatusWindow,
  useLifeLevel,
} from "./ui";

type NavTab = "status" | "loadout" | "history";

export function App() {
  const ll = useLifeLevel();
  const [activeTab, setActiveTab] = useState<NavTab>("status");
  const [reportingQuestId, setReportingQuestId] = useState<string | null>(null);

  const habitsById = useMemo(
    () => new Map(ll.habits.map((h) => [h.id, h])),
    [ll.habits],
  );

  const todayQuestsByHabitId = useMemo(
    () => new Map(ll.todayQuests.map((q) => [q.habitId, q])),
    [ll.todayQuests],
  );

  const reportingQuest = useMemo(() => {
    if (!reportingQuestId) return null;
    const found = ll.activeTodayQuests.find((q) => q.id === reportingQuestId);
    if (!found || found.status === "cleared" || found.status === "missed") {
      return null;
    }
    return found;
  }, [ll.activeTodayQuests, reportingQuestId]);

  if (ll.loading) {
    return (
      <main className="ll-boot-shell">
        <section className="ll-card ll-boot-card" aria-label="Loading LifeLevel">
          <p className="ll-kicker">SYSTEM // WAKING</p>
          <p className="ll-subcopy">Reading local vault...</p>
        </section>
      </main>
    );
  }

  if (ll.error && !ll.profile) {
    return (
      <main className="ll-boot-shell">
        <section className="ll-card ll-boot-card" role="alert">
          <p className="ll-kicker">SYSTEM // STORAGE ERROR</p>
          <p className="ll-subcopy">{ll.error}</p>
          <button
            type="button"
            className="ll-btn ll-btn--primary"
            onClick={() => void ll.refreshNow()}
          >
            Retry
          </button>
        </section>
      </main>
    );
  }

  if (!ll.profile || !ll.rankProgress) {
    return (
      <AwakeningView
        onAwaken={async (name, initialHabits) => {
          await ll.awaken(name, initialHabits);
          setActiveTab("status");
        }}
        onImportBackup={async (rawJson) => {
          await ll.importBackupJson(rawJson);
          setActiveTab("status");
        }}
      />
    );
  }

  const activeTimerForReporting = reportingQuest
    ? (ll.activeTimersByQuestId.get(reportingQuest.id) ?? null)
    : null;

  return (
    <div className="ll-app-shell">
      <main className="ll-main" id="main-content">
        {ll.error && (
          <div className="ll-alert ll-alert--ember" role="alert">
            {ll.error}
          </div>
        )}

        {activeTab === "status" && (
          <StatusWindow
            profile={ll.profile}
            rankProgress={ll.rankProgress}
            mirroredStats={ll.mirroredStats}
            todayDayKey={ll.todayDayKey}
            dawnInfo={ll.dawnInfo}
            activeTodayQuests={ll.activeTodayQuests}
            habitsById={habitsById}
            activeTimersByQuestId={ll.activeTimersByQuestId}
            daySatisfied={ll.daySatisfied}
            systemNotices={ll.systemNotices}
            sessionNotices={ll.sessionNotices}
            recallEligibility={ll.recallEligibility}
            recallEligibleQuests={ll.recallEligibleQuests}
            now={ll.now}
            onOpenReport={(quest) => setReportingQuestId(quest.id)}
            onApplyRecall={ll.applyWeeklyRecall}
            onDismissSessionNotice={ll.dismissSessionNotice}
            onNavigateToLoadout={() => setActiveTab("loadout")}
          />
        )}

        {activeTab === "loadout" && (
          <LoadoutView
            activeHabits={ll.activeHabits}
            retiredHabits={ll.retiredHabits}
            todayQuestsByHabitId={todayQuestsByHabitId}
            canAddMore={ll.canAddMoreHabits}
            onAddHabit={ll.addHabit}
            onEditHabit={ll.editHabit}
            onRetireHabit={ll.retireHabitById}
            onReplaceHabit={ll.replaceHabitById}
          />
        )}

        {activeTab === "history" && (
          <HistoryBackupView
            quests={ll.quests}
            todayDayKey={ll.todayDayKey}
            onExportBackup={ll.exportBackupJson}
            onImportBackup={async (rawJson) => {
              await ll.importBackupJson(rawJson);
              setReportingQuestId(null);
            }}
          />
        )}
      </main>

      <nav className="ll-bottom-nav" aria-label="Primary navigation">
        <div className="ll-bottom-nav-inner">
          <button
            type="button"
            className={`ll-nav-btn${activeTab === "status" ? " is-active" : ""}`}
            aria-current={activeTab === "status" ? "page" : undefined}
            onClick={() => setActiveTab("status")}
          >
            <svg
              className="ll-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="12 2 20 7 20 17 12 22 4 17 4 7 12 2" />
              <line x1="12" y1="8" x2="12" y2="16" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
            <span>Status</span>
          </button>

          <button
            type="button"
            className={`ll-nav-btn${activeTab === "loadout" ? " is-active" : ""}`}
            aria-current={activeTab === "loadout" ? "page" : undefined}
            onClick={() => setActiveTab("loadout")}
          >
            <svg
              className="ll-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="4" width="16" height="4" rx="1" />
              <rect x="4" y="10" width="16" height="4" rx="1" />
              <rect x="4" y="16" width="16" height="4" rx="1" />
            </svg>
            <span>Loadout</span>
          </button>

          <button
            type="button"
            className={`ll-nav-btn${activeTab === "history" ? " is-active" : ""}`}
            aria-current={activeTab === "history" ? "page" : undefined}
            onClick={() => setActiveTab("history")}
          >
            <svg
              className="ll-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15.5 14" />
            </svg>
            <span>History</span>
          </button>
        </div>
      </nav>

      {reportingQuest && (
        <ReportSheet
          quest={reportingQuest}
          habit={habitsById.get(reportingQuest.habitId)}
          activeTimer={activeTimerForReporting}
          onClose={() => setReportingQuestId(null)}
          onSubmitProof={ll.reportQuestProgress}
          onStartTimer={ll.startTimerForQuest}
          onCancelTimer={ll.cancelTimerForQuest}
          onStopAndRecordTimer={ll.stopAndRecordTimer}
        />
      )}
    </div>
  );
}

export default App;
