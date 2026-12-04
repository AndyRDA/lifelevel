import type { LockedQuest, ReportOutcome } from "../../game";

function streakEffect(quest: LockedQuest, outcome: ReportOutcome): string {
  if (outcome.mendsFracture) return "Mends fractured streak and awards full EXP.";
  if (outcome.isFullClear) return "Meets locked target. Advances streak.";
  if (quest.kind === "recovery") {
    return "Proportional EXP only. Reach the full recovery target to mend your fractured streak.";
  }
  return "Proportional EXP. Streak holds without advancing.";
}

interface PreviewBoxProps {
  quest: LockedQuest;
  outcome: ReportOutcome;
  verdictSuffix?: string;
  note?: string;
}

export function PreviewBox({ quest, outcome, verdictSuffix, note }: PreviewBoxProps) {
  return (
    <div
      className={`ll-preview-box ${outcome.isFullClear ? "ll-preview-box--full" : "ll-preview-box--partial"}`}
      aria-live="polite"
    >
      <div className="ll-preview-top">
        <span className="ll-preview-verdict">
          {outcome.isFullClear ? "FULL CLEAR" : "PARTIAL CLEAR"}
          {verdictSuffix && ` ${verdictSuffix}`}
        </span>
        <span className="ll-preview-delta ll-mono">+{outcome.expDelta} EXP</span>
      </div>
      <p className="ll-preview-detail">
        {streakEffect(quest, outcome)}
        {note && ` ${note}`}
      </p>
    </div>
  );
}
