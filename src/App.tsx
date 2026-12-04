import { useState, type ReactNode } from "react";
import { AwakeningView } from "./ui/AwakeningView";
import { HistoryBackupView } from "./ui/HistoryBackupView";
import { LoadoutView } from "./ui/LoadoutView";
import { ReportSheet } from "./ui/report/ReportSheet";
import { StatusWindow } from "./ui/StatusWindow";
import { useLifeLevel } from "./ui/useLifeLevel";

type Tab = "status" | "loadout" | "history";

const TABS: readonly { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: "status",
    label: "Status",
    icon: (
      <>
        <polygon points="12 2 20 7 20 17 12 22 4 17 4 7 12 2" />
        <line x1="12" y1="8" x2="12" y2="16" />
        <line x1="8" y1="12" x2="16" y2="12" />
      </>
    ),
  },
  {
    id: "loadout",
    label: "Loadout",
    icon: (
      <>
        <rect x="4" y="4" width="16" height="4" rx="1" />
        <rect x="4" y="10" width="16" height="4" rx="1" />
        <rect x="4" y="16" width="16" height="4" rx="1" />
      </>
    ),
  },
  {
    id: "history",
    label: "History",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15.5 14" />
      </>
    ),
  },
];

function BootCard({ kicker, alert, children }: { kicker: string; alert?: boolean; children: ReactNode }) {
  return (
    <main className="ll-boot-shell">
      <section className="ll-card ll-boot-card" role={alert ? "alert" : undefined}>
        <p className="ll-kicker">{kicker}</p>
        {children}
      </section>
    </main>
  );
}

export function App() {
  const { state, view, session } = useLifeLevel();
  const [activeTab, setActiveTab] = useState<Tab>("status");
  const [reportingQuestId, setReportingQuestId] = useState<string | null>(null);

  if (state.status === "loading") {
    return (
      <BootCard kicker="SYSTEM // WAKING">
        <p className="ll-subcopy">Reading local vault...</p>
      </BootCard>
    );
  }

  if (state.status === "error") {
    return (
      <BootCard kicker="SYSTEM // STORAGE ERROR" alert>
        <p className="ll-subcopy">{state.error}</p>
        <button type="button" className="ll-btn ll-btn--primary" onClick={() => void session.load()}>
          Retry
        </button>
      </BootCard>
    );
  }

  if (!state.profile) {
    return (
      <AwakeningView
        onAwaken={async (name, habits) => {
          await session.awaken(name, habits);
          setActiveTab("status");
        }}
        onImportBackup={async (json) => {
          await session.importBackup(json);
          setActiveTab("status");
        }}
      />
    );
  }

  const reportingQuest = view.todayQuests.find(
    (quest) => quest.id === reportingQuestId && quest.status !== "cleared",
  );
  const reportingHabit = reportingQuest && view.habitsById.get(reportingQuest.habitId);

  return (
    <div className="ll-app-shell">
      <main className="ll-main" id="main-content">
        {state.error && (
          <div className="ll-alert ll-alert--ember" role="alert">
            {state.error}
          </div>
        )}

        {activeTab === "status" && (
          <StatusWindow
            profile={state.profile}
            dayKey={state.dayKey}
            view={view}
            notices={state.notices}
            onOpenReport={setReportingQuestId}
            onRecall={session.recall}
            onDismissNotice={session.dismissNotice}
            onOpenLoadout={() => setActiveTab("loadout")}
          />
        )}

        {activeTab === "loadout" && (
          <LoadoutView
            activeHabits={view.activeHabits}
            retiredHabits={view.retiredHabits}
            todayQuests={view.todayQuests}
            onAddHabit={session.addHabit}
            onEditHabit={session.editHabit}
            onRetireHabit={session.retireHabit}
            onReplaceHabit={session.replaceHabit}
          />
        )}

        {activeTab === "history" && (
          <HistoryBackupView
            quests={state.quests}
            todayDayKey={state.dayKey}
            onExportBackup={session.exportBackup}
            onImportBackup={session.importBackup}
          />
        )}
      </main>

      <nav className="ll-bottom-nav" aria-label="Primary navigation">
        <div className="ll-bottom-nav-inner">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`ll-nav-btn${activeTab === tab.id ? " is-active" : ""}`}
              aria-current={activeTab === tab.id ? "page" : undefined}
              onClick={() => setActiveTab(tab.id)}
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
                {tab.icon}
              </svg>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {reportingQuest && reportingHabit && (
        <ReportSheet
          key={reportingQuest.id}
          quest={reportingQuest}
          habit={reportingHabit}
          timer={view.timersByQuestId.get(reportingQuest.id) ?? null}
          onClose={() => setReportingQuestId(null)}
          onReport={session.report}
          onStartTimer={session.startTimer}
          onCancelTimer={session.cancelTimer}
          onStopTimer={session.stopTimer}
        />
      )}
    </div>
  );
}
