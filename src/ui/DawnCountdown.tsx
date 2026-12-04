import { getNextDawn } from "../game";
import { formatClock } from "./format";
import { useNow } from "./hooks";

export function DawnCountdown({ className }: { className?: string }) {
  const now = useNow(1000);
  return (
    <span className={className}>
      {formatClock(getNextDawn(now).getTime() - now.getTime(), { padHours: true })}
    </span>
  );
}
