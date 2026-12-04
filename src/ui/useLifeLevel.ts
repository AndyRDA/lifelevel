import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  calculateMirroredStats,
  getActiveHabits,
  getNextDawn,
  getRankProgress,
  getRecallableQuests,
  isDaySatisfied,
} from "../game";
import { storage } from "../storage/store";
import { createSession, type Session, type SessionState } from "./session";

const appSession = createSession(storage);

function deriveView(state: SessionState) {
  const activeHabits = getActiveHabits(state.habits);
  const activeIds = new Set(activeHabits.map((habit) => habit.id));
  const todayQuests = state.quests.filter(
    (quest) => quest.dayKey === state.dayKey && activeIds.has(quest.habitId),
  );
  return {
    activeHabits,
    retiredHabits: state.habits.filter((habit) => habit.status === "retired"),
    habitsById: new Map(state.habits.map((habit) => [habit.id, habit])),
    timersByQuestId: new Map(state.timers.map((timer) => [timer.questId, timer])),
    todayQuests,
    daySatisfied: isDaySatisfied(todayQuests),
    rankProgress: getRankProgress(state.profile?.lifetimeExp ?? 0),
    stats: calculateMirroredStats(state.habits, state.quests),
    recallableQuests: state.profile
      ? getRecallableQuests(state.profile, state.quests, state.dayKey)
      : [],
  };
}

export type LifeLevelView = ReturnType<typeof deriveView>;

/**
 * Subscribes to the app session and keeps the day current: it re-locks at the next 04:00 and
 * whenever the app regains focus, since timers do not fire while a phone is asleep.
 */
export function useLifeLevel(session: Session = appSession) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const view = useMemo(() => deriveView(state), [state]);
  const awakened = state.profile !== null;

  useEffect(() => {
    void session.load();
  }, [session]);

  useEffect(() => {
    if (!awakened) {
      return;
    }
    const refresh = () => void session.refresh();
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const dawnTimer = window.setTimeout(refresh, getNextDawn(new Date()).getTime() - Date.now() + 1000);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(dawnTimer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refresh);
    };
  }, [session, awakened, state.dayKey]);

  return { state, view, session };
}
