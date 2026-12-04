import { useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  compareDayKeys,
  type DayKey,
  type LockedQuest,
} from "../game";
import { BackupValidationError } from "../storage";
import {
  formatDayHeading,
  formatProofSourceLabel,
  formatQuestKindLabel,
  formatQuestProgress,
  formatQuestStatusLabel,
} from "./format";
import type { ExportResult } from "./useLifeLevel";

export interface HistoryBackupViewProps {
  quests: LockedQuest[];
  todayDayKey: DayKey;
  onExportBackup: () => Promise<ExportResult>;
  onImportBackup: (rawJson: string) => Promise<void>;
}

interface DayGroup {
  dayKey: DayKey;
  quests: LockedQuest[];
  totalExp: number;
}

export function HistoryBackupView({
  quests,
  todayDayKey,
  onExportBackup,
  onImportBackup,
}: HistoryBackupViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const dayGroups = useMemo<DayGroup[]>(() => {
    // Show all resolved/missed/partial quests, plus today's reported quests
    const visibleQuests = quests.filter(
      (q) => q.status !== "open" || q.dayKey !== todayDayKey,
    );

    const byDay = new Map<DayKey, LockedQuest[]>();
    for (const quest of visibleQuests) {
      const list = byDay.get(quest.dayKey);
      if (list) {
        list.push(quest);
      } else {
        byDay.set(quest.dayKey, [quest]);
      }
    }

    const sortedDayKeys = Array.from(byDay.keys()).sort((a, b) =>
      compareDayKeys(b, a),
    );

    return sortedDayKeys.map((dayKey) => {
      const dayQuests = byDay.get(dayKey) ?? [];
      const totalExp = dayQuests.reduce((sum, q) => sum + q.expAwarded, 0);
      return { dayKey, quests: dayQuests, totalExp };
    });
  }, [quests, todayDayKey]);

  const handleExport = async () => {
    setExportStatus(null);
    setExportError(null);
    setBusy(true);
    try {
      const { filename, json } = await onExportBackup();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setExportStatus(`Exported ${filename}`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Could not export backup.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportError(null);
    setImportStatus(null);
    setBusy(true);
    try {
      const text = await file.text();
      await onImportBackup(text);
      setImportStatus(`Restored hunter state from ${file.name}.`);
    } catch (err) {
      if (err instanceof BackupValidationError) {
        setImportError(err.message);
      } else {
        setImportError(
          err instanceof Error ? err.message : "Could not import backup file.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ll-view-stack">
      {/* Backup & Restore Card */}
      <section className="ll-card" aria-labelledby="backup-heading">
        <p className="ll-kicker">LOCAL VAULT &middot; BACKUP</p>
        <h1 id="backup-heading" className="ll-card-title">
          Export &amp; Restore
        </h1>
        <p className="ll-subcopy">
          Your progress lives in IndexedDB on this device. Export a JSON snapshot
          regularly so you can restore your hunter on a fresh browser or phone.
        </p>

        <div className="ll-backup-actions">
          <button
            type="button"
            className="ll-btn ll-btn--primary"
            onClick={() => void handleExport()}
            disabled={busy}
          >
            Export JSON
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="ll-sr-only"
            onChange={handleFileChange}
            aria-label="Import LifeLevel backup JSON file"
          />
          <button
            type="button"
            className="ll-btn ll-btn--secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            Import JSON
          </button>
        </div>

        {exportStatus && (
          <div className="ll-alert ll-alert--sage ll-mono" role="status">
            {exportStatus}
          </div>
        )}

        {exportError && (
          <div className="ll-alert ll-alert--ember" role="alert">
            <strong>Export failed:</strong> {exportError}
          </div>
        )}

        {importStatus && (
          <div className="ll-alert ll-alert--sage" role="status">
            {importStatus}
          </div>
        )}

        {importError && (
          <div className="ll-alert ll-alert--ember" role="alert">
            <strong>Invalid backup:</strong> {importError}
          </div>
        )}
      </section>

      {/* Chronological Quest Chronicle */}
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
            <p className="ll-subcopy">
              Cleared, partial, and missed quests appear here grouped by day.
            </p>
          </div>
        ) : (
          <div className="ll-day-groups">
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
                  <span className="ll-day-card-exp ll-mono">
                    +{group.totalExp} EXP
                  </span>
                </header>

                <ul className="ll-history-list">
                  {group.quests.map((quest) => (
                    <li key={quest.id} className="ll-history-row">
                      <div className="ll-history-main">
                        <div className="ll-history-title-row">
                          <span className="ll-history-name">{quest.habitName}</span>
                          {quest.kind !== "standard" && (
                            <span className="ll-tag ll-tag--stone ll-mono">
                              {formatQuestKindLabel(quest.kind)}
                            </span>
                          )}
                          {quest.recalled && (
                            <span className="ll-tag ll-tag--amber ll-mono">
                              Recalled
                            </span>
                          )}
                        </div>
                        <div className="ll-history-sub ll-mono">
                          <span>{formatQuestProgress(quest)}</span>
                          {quest.proofSource && (
                            <span>
                              &middot; {formatProofSourceLabel(quest.proofSource)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="ll-history-right">
                        <span
                          className={`ll-status-pill ll-mono ll-status-pill--${quest.status}`}
                        >
                          {formatQuestStatusLabel(quest.status)}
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
