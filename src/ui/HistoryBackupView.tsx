import { useMemo, useState } from "react";
import type { DayKey, LockedQuest } from "../game";
import { ErrorAlert, JsonFilePicker } from "./controls";
import {
  PROOF_SOURCE_LABELS,
  QUEST_KIND_LABELS,
  QUEST_STATUS_LABELS,
  formatDayHeading,
  formatQuestProgress,
} from "./format";
import { useAsyncAction } from "./hooks";

interface HistoryBackupViewProps {
  quests: LockedQuest[];
  todayDayKey: DayKey;
  onExportBackup: () => Promise<{ filename: string; json: string }>;
  onImportBackup: (json: string) => Promise<void>;
}

function downloadJson(filename: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function HistoryBackupView({ quests, todayDayKey, onExportBackup, onImportBackup }: HistoryBackupViewProps) {
  const exporter = useAsyncAction();
  const importer = useAsyncAction();
  const [status, setStatus] = useState<string | null>(null);
  const busy = exporter.busy || importer.busy;

  const dayGroups = useMemo(() => {
    const byDay = new Map<DayKey, LockedQuest[]>();
    for (const quest of quests) {
      if (quest.status === "open" && quest.dayKey === todayDayKey) continue;
      byDay.set(quest.dayKey, [...(byDay.get(quest.dayKey) ?? []), quest]);
    }
    return [...byDay]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([dayKey, dayQuests]) => ({
        dayKey,
        quests: dayQuests,
        totalExp: dayQuests.reduce((sum, quest) => sum + quest.expAwarded, 0),
      }));
  }, [quests, todayDayKey]);

  const handleExport = () => {
    setStatus(null);
    void exporter.run(async () => {
      const { filename, json } = await onExportBackup();
      downloadJson(filename, json);
      setStatus(`Exported ${filename}`);
    });
  };

  const handleImport = (file: File) => {
    setStatus(null);
    void importer.run(async () => {
      await onImportBackup(await file.text());
      setStatus(`Restored hunter state from ${file.name}.`);
    });
  };

  return (
    <div className="ll-view-stack">
      <section className="ll-card" aria-labelledby="backup-heading">
        <p className="ll-kicker">LOCAL VAULT &middot; BACKUP</p>
        <h1 id="backup-heading" className="ll-card-title">
          Export &amp; Restore
        </h1>
        <p className="ll-subcopy">
          Your progress lives in IndexedDB on this device. Export a JSON snapshot regularly so you can restore your
          hunter on a fresh browser or phone.
        </p>

        <div className="ll-backup-actions">
          <button type="button" className="ll-btn ll-btn--primary" onClick={handleExport} disabled={busy}>
            Export JSON
          </button>
          <JsonFilePicker className="ll-btn ll-btn--secondary" disabled={busy} onPick={handleImport}>
            Import JSON
          </JsonFilePicker>
        </div>

        {status && (
          <div className="ll-alert ll-alert--sage" role="status">
            {status}
          </div>
        )}
        <ErrorAlert label="Export failed:" message={exporter.error} />
        <ErrorAlert label="Backup rejected:" message={importer.error} />
      </section>

      <section className="ll-history-section" aria-labelledby="history-heading">
        <div className="ll-section-header">
          <div>
            <p className="ll-kicker">CHRONICLE</p>
            <h2 id="history-heading" className="ll-section-title">
              Quest History
            </h2>
          </div>
          <span className="ll-slot-counter ll-mono">
            {dayGroups.length} {dayGroups.length === 1 ? "DAY" : "DAYS"}
          </span>
        </div>

        {dayGroups.length === 0 ? (
          <div className="ll-card ll-empty-card">
            <p className="ll-card-title">No quest records yet</p>
            <p className="ll-subcopy">Cleared, partial, and missed quests appear here grouped by day.</p>
          </div>
        ) : (
          <div className="ll-history-section">
            {dayGroups.map((group) => (
              <article key={group.dayKey} className="ll-card ll-day-card">
                <header className="ll-day-card-head">
                  <div>
                    <h3 className="ll-day-card-title">
                      {formatDayHeading(group.dayKey)}
                      {group.dayKey === todayDayKey ? " · Today" : ""}
                    </h3>
                    <span className="ll-day-card-key ll-mono">{group.dayKey}</span>
                  </div>
                  <span className="ll-day-card-exp ll-mono">+{group.totalExp} EXP</span>
                </header>

                <ul className="ll-plain-list ll-history-list">
                  {group.quests.map((quest) => (
                    <li key={quest.id} className="ll-history-row">
                      <div className="ll-history-main">
                        <div className="ll-history-title-row">
                          <span className="ll-history-name">{quest.habitName}</span>
                          {quest.kind !== "standard" && (
                            <span className="ll-tag ll-tag--stone ll-mono">{QUEST_KIND_LABELS[quest.kind]}</span>
                          )}
                          {quest.recalled && <span className="ll-tag ll-tag--amber ll-mono">Recalled</span>}
                        </div>
                        <div className="ll-history-sub ll-mono">
                          <span>{formatQuestProgress(quest)}</span>
                          {quest.proofSource && <span>&middot; {PROOF_SOURCE_LABELS[quest.proofSource]}</span>}
                        </div>
                      </div>
                      <div className="ll-history-right">
                        <span className={`ll-status-pill ll-mono ll-status-pill--${quest.status}`}>
                          {QUEST_STATUS_LABELS[quest.status]}
                        </span>
                        <span className="ll-history-exp ll-mono">
                          {quest.expAwarded > 0 ? `+${quest.expAwarded} EXP` : "0 EXP"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
