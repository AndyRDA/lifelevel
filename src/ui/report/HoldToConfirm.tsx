import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const HOLD_DURATION_MS = 850;
const RING_RADIUS = 54;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface HoldToConfirmProps {
  label: string;
  expLabel: string;
  busy: boolean;
  idleHint: string;
  /** Resolves false when confirming failed, which resets the ring for another hold. */
  onConfirm: () => Promise<boolean>;
}

/** A press-and-hold button, so a stray tap can never clear a quest. Space or Enter holds from the keyboard. */
export function HoldToConfirm({ label, expLabel, busy, idleHint, onConfirm }: HoldToConfirmProps) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [strayTap, setStrayTap] = useState(false);
  const startRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const confirmedRef = useRef(false);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const stopAnimation = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    startRef.current = null;
    setHolding(false);
  };

  const pulseConfirm = () => {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    navigator.vibrate(12);
  };

  const confirm = async () => {
    confirmedRef.current = true;
    stopAnimation();
    setProgress(1);
    pulseConfirm();
    if (!(await onConfirm())) {
      confirmedRef.current = false;
      setProgress(0);
    }
  };

  const begin = () => {
    if (busy || confirmedRef.current || startRef.current !== null) return;
    setStrayTap(false);
    setHolding(true);
    startRef.current = performance.now();
    const step = (timestamp: number) => {
      if (startRef.current === null) return;
      const ratio = Math.min(1, (timestamp - startRef.current) / HOLD_DURATION_MS);
      setProgress(ratio);
      if (ratio >= 1) {
        void confirm();
      } else {
        frameRef.current = requestAnimationFrame(step);
      }
    };
    frameRef.current = requestAnimationFrame(step);
  };

  const cancel = (showHint: boolean) => {
    if (confirmedRef.current) return;
    const wasHolding = startRef.current !== null;
    stopAnimation();
    setProgress(0);
    if (wasHolding && showHint) setStrayTap(true);
  };

  const isHoldKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";

  return (
    <div className="ll-ceremony-block">
      <p className="ll-subcopy ll-center">Press and hold to seal completion. Stray taps do not clear the day.</p>

      <div className="ll-hold-stage">
        <button
          type="button"
          className={`ll-hold-btn${holding ? " is-holding" : ""}${progress >= 1 || busy ? " is-complete" : ""}`}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
            if (e.pointerType === "mouse" && e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            begin();
          }}
          onPointerUp={() => cancel(true)}
          onPointerLeave={() => cancel(true)}
          onPointerCancel={() => cancel(false)}
          onKeyDown={(e) => {
            if (!isHoldKey(e)) return;
            e.preventDefault();
            if (!e.repeat) begin();
          }}
          onKeyUp={(e) => {
            if (!isHoldKey(e)) return;
            e.preventDefault();
            cancel(true);
          }}
          onBlur={() => cancel(false)}
          disabled={busy}
          aria-label={label}
        >
          <svg className="ll-hold-ring" viewBox="0 0 128 128" aria-hidden="true">
            <circle className="ll-hold-ring-track" cx="64" cy="64" r={RING_RADIUS} />
            <circle
              className="ll-hold-ring-fill"
              cx="64"
              cy="64"
              r={RING_RADIUS}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
            />
          </svg>
          <span className="ll-hold-inner">
            <span className="ll-hold-verb">{busy ? "SEALING..." : holding ? "HOLDING..." : "HOLD TO SEAL"}</span>
            <span className="ll-hold-exp ll-mono">{expLabel}</span>
          </span>
        </button>
      </div>

      <div className="ll-bar-track ll-bar-track--thin" aria-hidden="true">
        <div className="ll-bar-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>

      {strayTap ? (
        <p className="ll-hold-feedback" role="status">
          Hold until the seal closes — a quick tap will not clear the quest.
        </p>
      ) : (
        <p className="ll-hold-feedback ll-muted-text">{idleHint}</p>
      )}
    </div>
  );
}
