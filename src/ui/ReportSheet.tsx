import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  getFullClearExp,
  type Habit,
  type LockedQuest,
  type ReportQuestOptions,
} from "../game";
import {
  createCheckinHonorProof,
  createHonorProofProvider,
  formatDurationClock,
  getElapsedMinutes,
  getElapsedMs,
  getRemainingMs,
  isTimerTargetReached,
  type ActiveTimer,
  type Proof,
} from "../proof";
import {
  formatQuestKindLabel,
  formatQuestProgress,
  formatTarget,
  formatWeightWithExp,
  previewQuestReport,
} from "./format";

const HOLD_DURATION_MS = 850;
const RING_RADIUS = 54;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface ReportSheetProps {
  quest: LockedQuest;
  habit: Habit | undefined;
  activeTimer: ActiveTimer | null;
  onClose: () => void;
  onSubmitProof: (
    questId: string,
    proof: Proof,
    options?: ReportQuestOptions,
  ) => Promise<void>;
  onStartTimer: (quest: LockedQuest) => Promise<ActiveTimer>;
  onCancelTimer: (questId: string) => Promise<void>;
  onStopAndRecordTimer: (quest: LockedQuest, timer: ActiveTimer) => Promise<boolean>;
}

export function ReportSheet({
  quest,
  habit,
  activeTimer,
  onClose,
  onSubmitProof,
  onStartTimer,
  onCancelTimer,
  onStopAndRecordTimer,
}: ReportSheetProps) {
  const isFractured = habit?.streak.health === "fractured";
  const fullExp = getFullClearExp(quest.weight);

  // Shared sheet state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Count & Manual Duration inputs
  const [countInput, setCountInput] = useState<string>(() =>
    quest.reportedAmount > 0 ? String(quest.target) : "",
  );
  const [durationMode, setDurationMode] = useState<"timer" | "honor">("timer");
  const [manualMinutesInput, setManualMinutesInput] = useState<string>(() =>
    quest.reportedAmount > 0 ? String(quest.target) : "",
  );

  // Live timer clock tick
  const [clockNow, setClockNow] = useState<Date>(() => new Date());

  // Check-in press-and-hold ceremony state
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [holdHint, setHoldHint] = useState<string | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const holdCompletedRef = useRef(false);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose]);

  // Live timer refresh (250ms for smooth progress)
  useEffect(() => {
    if (!activeTimer) return;
    setClockNow(new Date());
    const id = window.setInterval(() => {
      setClockNow(new Date());
    }, 250);
    return () => window.clearInterval(id);
  }, [activeTimer]);

  // Cleanup animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const stopHoldAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    holdStartRef.current = null;
    setIsHolding(false);
  }, []);

  const completeCheckin = useCallback(async () => {
    if (holdCompletedRef.current || busy) return;
    holdCompletedRef.current = true;
    stopHoldAnimation();
    setHoldProgress(1);
    setBusy(true);
    setError(null);

    try {
      const proof = createCheckinHonorProof();
      await onSubmitProof(quest.id, proof, { mode: "total" });
      onClose();
    } catch (err) {
      holdCompletedRef.current = false;
      setHoldProgress(0);
      setError(err instanceof Error ? err.message : "Could not record check-in.");
      setBusy(false);
    }
  }, [busy, onClose, onSubmitProof, quest.id, stopHoldAnimation]);

  const beginHold = useCallback(() => {
    if (busy || holdCompletedRef.current || holdStartRef.current !== null) return;
    setError(null);
    setHoldHint(null);
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const step = (timestamp: number) => {
      const start = holdStartRef.current;
      if (start === null) return;
      const elapsed = timestamp - start;
      const ratio = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldProgress(ratio);

      if (ratio >= 1) {
        void completeCheckin();
        return;
      }

      rafIdRef.current = window.requestAnimationFrame(step);
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  }, [busy, completeCheckin]);

  const cancelHold = useCallback(
    (showStrayTapHint: boolean) => {
      if (holdCompletedRef.current) return;
      const wasHolding = holdStartRef.current !== null;
      stopHoldAnimation();
      setHoldProgress(0);
      if (wasHolding && showStrayTapHint) {
        setHoldHint(
          "Hold until the seal closes — a quick tap will not clear the quest.",
        );
      }
    },
    [stopHoldAnimation],
  );

  const handleHoldPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    beginHold();
  };

  const handleHoldPointerUp = () => {
    cancelHold(true);
  };

  const handleHoldKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) {
        beginHold();
      }
    }
  };

  const handleHoldKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      cancelHold(true);
    }
  };

  // Count submission via Honor ProofProvider
  const trimmedCount = countInput.trim();
  const parsedCount =
    trimmedCount.length > 0 && Number.isFinite(Number(trimmedCount))
      ? Math.round(Number(trimmedCount))
      : Number.NaN;
  const countPreview = previewQuestReport(
    quest,
    parsedCount,
    "total",
    isFractured,
  );
  const countMustExceedPrior =
    quest.reportedAmount > 0 &&
    countPreview.valid &&
    parsedCount <= quest.reportedAmount;

  const handleCountSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!countPreview.valid || countMustExceedPrior) {
      setError(
        quest.reportedAmount > 0
          ? `Enter a total higher than ${quest.reportedAmount}.`
          : "Enter a positive amount.",
      );
      return;
    }

    setBusy(true);
    try {
      const provider = createHonorProofProvider(() => parsedCount);
      const proof = await provider.run(quest);
      if (!proof) {
        setBusy(false);
        return;
      }
      await onSubmitProof(quest.id, proof, { mode: "total" });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record progress.");
      setBusy(false);
    }
  };

  // Manual Duration submission via Honor ProofProvider (same EXP, source: "honor")
  const trimmedManualMinutes = manualMinutesInput.trim();
  const parsedManualMinutes =
    trimmedManualMinutes.length > 0 && Number.isFinite(Number(trimmedManualMinutes))
      ? Math.round(Number(trimmedManualMinutes))
      : Number.NaN;
  const manualDurationPreview = previewQuestReport(
    quest,
    parsedManualMinutes,
    "total",
    isFractured,
  );
  const manualMustExceedPrior =
    quest.reportedAmount > 0 &&
    manualDurationPreview.valid &&
    parsedManualMinutes <= quest.reportedAmount;

  const handleManualDurationSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!manualDurationPreview.valid || manualMustExceedPrior) {
      setError(
        quest.reportedAmount > 0
          ? `Enter total minutes higher than ${quest.reportedAmount}.`
          : "Enter at least 1 minute.",
      );
      return;
    }

    setBusy(true);
    try {
      const provider = createHonorProofProvider(() => parsedManualMinutes);
      const proof = await provider.run(quest);
      if (!proof) {
        setBusy(false);
        return;
      }
      await onSubmitProof(quest.id, proof, { mode: "total" });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record duration.");
      setBusy(false);
    }
  };

  // Live Timer controls
  const elapsedMs = activeTimer ? getElapsedMs(activeTimer, clockNow) : 0;
  const elapsedWholeMinutes = activeTimer
    ? getElapsedMinutes(activeTimer, clockNow, "floor")
    : 0;
  const remainingMs = activeTimer ? getRemainingMs(activeTimer, quest, clockNow) : 0;
  const timerTargetReached = activeTimer
    ? isTimerTargetReached(activeTimer, quest, clockNow)
    : false;
  const remainingTargetMinutes = Math.max(0, quest.target - quest.reportedAmount);
  const timerProgressPct =
    activeTimer && remainingTargetMinutes > 0
      ? Math.min(100, Math.round((elapsedMs / (remainingTargetMinutes * 60_000)) * 100))
      : activeTimer
        ? 100
        : 0;

  const timerStopPreview = previewQuestReport(
    quest,
    elapsedWholeMinutes,
    "increment",
    isFractured,
  );

  const handleStartTimer = async () => {
    setError(null);
    setBusy(true);
    try {
      await onStartTimer(quest);
      setClockNow(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start timer.");
    } finally {
      setBusy(false);
    }
  };

  const handleStopTimer = async () => {
    if (!activeTimer) return;
    setError(null);
    setBusy(true);
    try {
      await onStopAndRecordTimer(quest, activeTimer);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record timer.");
      setBusy(false);
    }
  };

  const handleDiscardTimer = async () => {
    if (!activeTimer) return;
    setError(null);
    setBusy(true);
    try {
      await onCancelTimer(quest.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not discard timer.");
    } finally {
      setBusy(false);
    }
  };

  const strokeOffset = RING_CIRCUMFERENCE * (1 - holdProgress);

  return (
    <div
      className="ll-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        className="ll-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-sheet-title"
      >
        <div className="ll-sheet-handle" aria-hidden="true" />

        <header className="ll-sheet-header">
          <div>
            <p className="ll-kicker">
              REPORT CEREMONY
              {quest.kind !== "standard"
                ? ` · ${formatQuestKindLabel(quest.kind).toUpperCase()}`
                : ""}
            </p>
            <h2 id="report-sheet-title" className="ll-sheet-title">
              {quest.habitName}
            </h2>
            <p className="ll-sheet-meta ll-mono">
              Target: {formatTarget(quest.target, quest.measure, quest.unit)} &middot;{" "}
              {formatWeightWithExp(quest.weight)}
            </p>
          </div>

          <button
            type="button"
            className="ll-icon-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Close report dialog"
          >
            &times;
          </button>
        </header>

        {quest.reportedAmount > 0 && (
          <div className="ll-inline-note ll-mono">
            Already logged today: {formatQuestProgress(quest)} (+{quest.expAwarded} /{" "}
            {fullExp} EXP)
          </div>
        )}

        {/* CHECK-IN MEASURE: Press-and-Hold Ceremony */}
        {quest.measure === "checkin" && (
          <div className="ll-ceremony-block">
            <p className="ll-subcopy ll-center">
              Press and hold to seal completion. Stray taps do not clear the day.
            </p>

            <div className="ll-hold-stage">
              <button
                type="button"
                className={`ll-hold-btn${isHolding ? " is-holding" : ""}`}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={handleHoldPointerDown}
                onPointerUp={handleHoldPointerUp}
                onPointerLeave={() => cancelHold(true)}
                onPointerCancel={() => cancelHold(false)}
                onKeyDown={handleHoldKeyDown}
                onKeyUp={handleHoldKeyUp}
                onBlur={() => cancelHold(false)}
                disabled={busy}
                aria-label={`Hold to confirm ${quest.habitName} for +${fullExp} EXP`}
              >
                <svg
                  className="ll-hold-ring"
                  viewBox="0 0 128 128"
                  aria-hidden="true"
                >
                  <circle
                    className="ll-hold-ring-track"
                    cx="64"
                    cy="64"
                    r={RING_RADIUS}
                  />
                  <circle
                    className="ll-hold-ring-fill"
                    cx="64"
                    cy="64"
                    r={RING_RADIUS}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={strokeOffset}
                  />
                </svg>
                <span className="ll-hold-inner">
                  <span className="ll-hold-verb">
                    {busy
                      ? "SEALING..."
                      : isHolding
                        ? "HOLDING..."
                        : "HOLD TO SEAL"}
                  </span>
                  <span className="ll-hold-exp ll-mono">+{fullExp} EXP</span>
                </span>
              </button>
            </div>

            <div className="ll-bar-track ll-bar-track--thin" aria-hidden="true">
              <div
                className="ll-bar-fill"
                style={{ width: `${Math.round(holdProgress * 100)}%` }}
              />
            </div>

            {holdHint ? (
              <p className="ll-hold-feedback" role="status">
                {holdHint}
              </p>
            ) : (
              <p className="ll-hold-feedback ll-muted-text">
                {isFractured
                  ? "Completing this recovery check-in mends your fractured streak."
                  : "Keyboard: focus button and hold Space or Enter."}
              </p>
            )}
          </div>
        )}

        {/* COUNT MEASURE */}
        {quest.measure === "count" && (
          <form className="ll-form" onSubmit={handleCountSubmit} noValidate>
            <div className="ll-field">
              <div className="ll-label-row">
                <label className="ll-label" htmlFor="report-count-input">
                  {quest.reportedAmount > 0
                    ? `Total done today${quest.unit ? ` (${quest.unit})` : ""}`
                    : `Amount completed${quest.unit ? ` (${quest.unit})` : ""}`}
                </label>
                <button
                  type="button"
                  className="ll-link-btn ll-mono"
                  onClick={() => setCountInput(String(quest.target))}
                >
                  Set target ({quest.target})
                </button>
              </div>
              <input
                id="report-count-input"
                className="ll-input ll-input--lg ll-mono"
                type="number"
                inputMode="numeric"
                min={quest.reportedAmount > 0 ? quest.reportedAmount + 1 : 1}
                step={1}
                value={countInput}
                onChange={(e) => {
                  setCountInput(e.target.value);
                  setError(null);
                }}
                placeholder={String(quest.target)}
                autoFocus
                required
              />
            </div>

            {countPreview.valid && !countMustExceedPrior && (
              <div
                className={`ll-preview-box ${
                  countPreview.isFullClear
                    ? "ll-preview-box--full"
                    : "ll-preview-box--partial"
                }`}
                aria-live="polite"
              >
                <div className="ll-preview-top">
                  <span className="ll-preview-verdict">
                    {countPreview.isFullClear ? "FULL CLEAR" : "PARTIAL CLEAR"}
                  </span>
                  <span className="ll-preview-delta ll-mono">
                    +{countPreview.expDelta} EXP
                  </span>
                </div>
                <p className="ll-preview-detail">
                  {countPreview.mendsFracture
                    ? "Mends fractured streak and awards full EXP."
                    : countPreview.isFullClear
                      ? "Meets locked target. Advances streak."
                      : quest.kind === "recovery"
                        ? "Proportional EXP only. Reach the full recovery target to mend your fractured streak."
                        : "Proportional EXP. Streak holds without advancing."}
                </p>
              </div>
            )}

            {countMustExceedPrior && (
              <p className="ll-inline-note">
                Already logged <span className="ll-mono">{quest.reportedAmount}</span>{" "}
                today. Enter a higher total to record additional progress.
              </p>
            )}

            {error && (
              <div className="ll-alert ll-alert--ember" role="alert">
                {error}
              </div>
            )}

            <div className="ll-form-actions">
              <button
                type="button"
                className="ll-btn ll-btn--ghost"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ll-btn ll-btn--primary"
                disabled={busy || !countPreview.valid || countMustExceedPrior}
              >
                {busy
                  ? "Recording..."
                  : countPreview.valid && !countMustExceedPrior
                    ? countPreview.isFullClear
                      ? `Confirm Clear (+${countPreview.expDelta} EXP)`
                      : `Log Partial (+${countPreview.expDelta} EXP)`
                    : "Confirm Report"}
              </button>
            </div>
          </form>
        )}

        {/* DURATION MEASURE: Persisted Live Timer + Honor Manual Entry */}
        {quest.measure === "duration" && (
          <div className="ll-duration-wrap">
            <div
              className="ll-seg-grid ll-seg-grid--2"
              role="tablist"
              aria-label="Duration reporting mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={durationMode === "timer"}
                className={`ll-seg-btn${durationMode === "timer" ? " is-selected" : ""}`}
                onClick={() => {
                  setDurationMode("timer");
                  setError(null);
                }}
              >
                <span className="ll-seg-title">Live Timer</span>
                <span className="ll-seg-sub">
                  {activeTimer ? "Running now" : "Timestamp-backed"}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={durationMode === "honor"}
                className={`ll-seg-btn${durationMode === "honor" ? " is-selected" : ""}`}
                onClick={() => {
                  setDurationMode("honor");
                  setError(null);
                }}
              >
                <span className="ll-seg-title">Honor Entry</span>
                <span className="ll-seg-sub">Manual minutes · Same EXP</span>
              </button>
            </div>

            {durationMode === "timer" ? (
              <div className="ll-timer-panel" role="tabpanel">
                {!activeTimer ? (
                  <>
                    <div className="ll-timer-readout">
                      <span className="ll-timer-clock ll-mono">
                        {formatDurationClock(remainingTargetMinutes * 60_000)}
                      </span>
                      <span className="ll-timer-caption">
                        {quest.reportedAmount > 0
                          ? `${remainingTargetMinutes} min remaining to clear`
                          : `${quest.target} min locked target`}
                      </span>
                    </div>

                    <p className="ll-subcopy ll-center">
                      Timer stores its start timestamp in local storage. Leaving or
                      reloading the app keeps elapsed time accurate.
                    </p>

                    {error && (
                      <div className="ll-alert ll-alert--ember" role="alert">
                        {error}
                      </div>
                    )}

                    <div className="ll-form-actions">
                      <button
                        type="button"
                        className="ll-btn ll-btn--ghost"
                        onClick={onClose}
                        disabled={busy}
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        className="ll-btn ll-btn--primary"
                        onClick={() => void handleStartTimer()}
                        disabled={busy}
                      >
                        {busy ? "Starting..." : "Start Timer"}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="ll-timer-readout">
                      <span
                        className={`ll-tag ll-mono ${
                          timerTargetReached ? "ll-tag--sage" : "ll-tag--amber"
                        }`}
                      >
                        {timerTargetReached ? "TARGET REACHED" : "TIMER RUNNING"}
                      </span>
                      <span className="ll-timer-clock ll-mono">
                        {formatDurationClock(elapsedMs)}
                      </span>
                      <span className="ll-timer-caption ll-mono">
                        {timerTargetReached
                          ? `Elapsed ${elapsedWholeMinutes} min · Ready to seal`
                          : `Remaining ${formatDurationClock(remainingMs)}`}
                      </span>
                    </div>

                    <div
                      className="ll-bar-track"
                      role="progressbar"
                      aria-label="Timer progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={timerProgressPct}
                    >
                      <div
                        className="ll-bar-fill"
                        style={{ width: `${timerProgressPct}%` }}
                      />
                    </div>

                    {elapsedWholeMinutes < 1 ? (
                      <div className="ll-inline-note">
                        Under 1 full minute elapsed. Stopping now discards the timer
                        without logging EXP.
                      </div>
                    ) : (
                      <div
                        className={`ll-preview-box ${
                          timerStopPreview.isFullClear
                            ? "ll-preview-box--full"
                            : "ll-preview-box--partial"
                        }`}
                        aria-live="polite"
                      >
                        <div className="ll-preview-top">
                          <span className="ll-preview-verdict">
                            {timerStopPreview.isFullClear
                              ? "FULL CLEAR"
                              : "PARTIAL CLEAR"}{" "}
                            ({elapsedWholeMinutes} min)
                          </span>
                          <span className="ll-preview-delta ll-mono">
                            +{timerStopPreview.expDelta} EXP
                          </span>
                        </div>
                        <p className="ll-preview-detail">
                          Recorded with proof source{" "}
                          <span className="ll-mono">timer</span>.
                          {timerStopPreview.isFullClear
                            ? timerStopPreview.mendsFracture
                              ? " Mends fractured streak."
                              : " Advances streak."
                            : " Streak holds without advancing."}
                        </p>
                      </div>
                    )}

                    {error && (
                      <div className="ll-alert ll-alert--ember" role="alert">
                        {error}
                      </div>
                    )}

                    <div className="ll-form-actions">
                      <button
                        type="button"
                        className="ll-btn ll-btn--ghost"
                        onClick={() => void handleDiscardTimer()}
                        disabled={busy}
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        className="ll-btn ll-btn--primary"
                        onClick={() => void handleStopTimer()}
                        disabled={busy}
                      >
                        {busy
                          ? "Recording..."
                          : elapsedWholeMinutes < 1
                            ? "Stop (< 1 min)"
                            : `Stop & Record (${elapsedWholeMinutes} min)`}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <form
                className="ll-form"
                role="tabpanel"
                onSubmit={handleManualDurationSubmit}
                noValidate
              >
                <div className="ll-field">
                  <div className="ll-label-row">
                    <label className="ll-label" htmlFor="report-duration-input">
                      {quest.reportedAmount > 0
                        ? "Total minutes completed today"
                        : "Minutes completed"}
                    </label>
                    <button
                      type="button"
                      className="ll-link-btn ll-mono"
                      onClick={() => setManualMinutesInput(String(quest.target))}
                    >
                      Set target ({quest.target} min)
                    </button>
                  </div>
                  <input
                    id="report-duration-input"
                    className="ll-input ll-input--lg ll-mono"
                    type="number"
                    inputMode="numeric"
                    min={quest.reportedAmount > 0 ? quest.reportedAmount + 1 : 1}
                    step={1}
                    value={manualMinutesInput}
                    onChange={(e) => {
                      setManualMinutesInput(e.target.value);
                      setError(null);
                    }}
                    placeholder={String(quest.target)}
                    autoFocus
                    required
                  />
                </div>

                {manualDurationPreview.valid && !manualMustExceedPrior && (
                  <div
                    className={`ll-preview-box ${
                      manualDurationPreview.isFullClear
                        ? "ll-preview-box--full"
                        : "ll-preview-box--partial"
                    }`}
                    aria-live="polite"
                  >
                    <div className="ll-preview-top">
                      <span className="ll-preview-verdict">
                        {manualDurationPreview.isFullClear
                          ? "FULL CLEAR"
                          : "PARTIAL CLEAR"}
                      </span>
                      <span className="ll-preview-delta ll-mono">
                        +{manualDurationPreview.expDelta} EXP
                      </span>
                    </div>
                    <p className="ll-preview-detail">
                      Recorded with proof source <span className="ll-mono">honor</span>{" "}
                      — same EXP as the timer.
                    </p>
                  </div>
                )}

                {manualMustExceedPrior && (
                  <p className="ll-inline-note">
                    Already logged <span className="ll-mono">{quest.reportedAmount}</span>{" "}
                    min today. Enter a higher total to record additional progress.
                  </p>
                )}

                {error && (
                  <div className="ll-alert ll-alert--ember" role="alert">
                    {error}
                  </div>
                )}

                <div className="ll-form-actions">
                  <button
                    type="button"
                    className="ll-btn ll-btn--ghost"
                    onClick={onClose}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="ll-btn ll-btn--primary"
                    disabled={
                      busy || !manualDurationPreview.valid || manualMustExceedPrior
                    }
                  >
                    {busy
                      ? "Recording..."
                      : manualDurationPreview.valid && !manualMustExceedPrior
                        ? manualDurationPreview.isFullClear
                          ? `Confirm Honor Clear (+${manualDurationPreview.expDelta} EXP)`
                          : `Log Partial (+${manualDurationPreview.expDelta} EXP)`
                        : "Confirm Honor Entry"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
