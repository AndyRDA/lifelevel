import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { BackupActions } from "./BackupControls";

const LONG_PRESS_MS = 550;

interface HunterVaultMenuProps {
  hunterName: string;
  onExportBackup: () => Promise<{ filename: string; json: string }>;
  onImportBackup: (json: string) => Promise<void>;
}

export function HunterVaultMenu({ hunterName, onExportBackup, onImportBackup }: HunterVaultMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const pressTimer = useRef<number | null>(null);

  const clearPress = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const startPress = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    clearPress();
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      setOpen(true);
    }, LONG_PRESS_MS);
  };

  return (
    <div className="ll-hunter-vault" ref={rootRef}>
      <div className="ll-hunter-vault-row">
        <h1
          className="ll-hunter-name"
          onPointerDown={startPress}
          onPointerUp={clearPress}
          onPointerLeave={clearPress}
          onPointerCancel={clearPress}
          onContextMenu={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
          title="Long-press for vault backup"
        >
          {hunterName}
        </h1>
        <button
          type="button"
          className="ll-vault-trigger"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label="Open hunter vault backup menu"
          onClick={() => setOpen((value) => !value)}
        >
          ···
        </button>
      </div>

      {open && (
        <div id={menuId} className="ll-vault-menu" role="menu" aria-label="Hunter vault">
          <p className="ll-kicker">LOCAL VAULT</p>
          <p className="ll-subcopy">Export or restore a JSON snapshot of this hunter.</p>
          <BackupActions
            layout="menu"
            exportClassName="ll-btn ll-btn--secondary ll-btn--sm ll-btn--full"
            importClassName="ll-btn ll-btn--ghost ll-btn--sm ll-btn--full"
            onExportBackup={onExportBackup}
            onImportBackup={onImportBackup}
          />
        </div>
      )}
    </div>
  );
}
