import { useState } from "react";
import { ErrorAlert, JsonFilePicker } from "./controls";
import { useAsyncAction } from "./hooks";

export function downloadJson(filename: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

interface BackupActionsProps {
  onExportBackup: () => Promise<{ filename: string; json: string }>;
  onImportBackup: (json: string) => Promise<void>;
  exportClassName?: string;
  importClassName?: string;
  layout?: "stack" | "menu";
}

export function BackupActions({
  onExportBackup,
  onImportBackup,
  exportClassName = "ll-btn ll-btn--primary",
  importClassName = "ll-btn ll-btn--secondary",
  layout = "stack",
}: BackupActionsProps) {
  const exporter = useAsyncAction();
  const importer = useAsyncAction();
  const [status, setStatus] = useState<string | null>(null);
  const busy = exporter.busy || importer.busy;

  return (
    <div className={layout === "menu" ? "ll-vault-actions" : "ll-backup-actions"}>
      <button
        type="button"
        className={exportClassName}
        disabled={busy}
        onClick={() => {
          setStatus(null);
          void exporter.run(async () => {
            const { filename, json } = await onExportBackup();
            downloadJson(filename, json);
            setStatus(`Exported ${filename}`);
          });
        }}
      >
        {exporter.busy ? "Exporting..." : "Export JSON"}
      </button>
      <JsonFilePicker
        className={importClassName}
        disabled={busy}
        onPick={(file) => {
          setStatus(null);
          void importer.run(async () => {
            await onImportBackup(await file.text());
            setStatus(`Restored hunter state from ${file.name}.`);
          });
        }}
      >
        {importer.busy ? "Importing..." : "Import JSON"}
      </JsonFilePicker>
      {status && (
        <div className="ll-alert ll-alert--sage" role="status">
          {status}
        </div>
      )}
      <ErrorAlert label="Export failed:" message={exporter.error} />
      <ErrorAlert label="Backup rejected:" message={importer.error} />
    </div>
  );
}
