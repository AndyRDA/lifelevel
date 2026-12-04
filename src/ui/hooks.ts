import { useCallback, useEffect, useState } from "react";

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The current time, re-read every `intervalMs`. Only the component that shows a clock re-renders. */
export function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Runs one async action at a time, tracking `busy` and the last error. Resolves true on success. */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}

export type AsyncAction = ReturnType<typeof useAsyncAction>;
