import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyRecall,
  canAddHabit,
  compareDayKeys,
  createHabit,
  createProfile,
  getActiveHabits,
  getDawnInfo,
  getDayKey,
  getRankProgress,
  getRecallEligibility,
  getRetiredHabits,
  isDaySatisfied,
  lockDay,
  replaceHabit,
  reportQuest,
  retireHabit,
  updateHabit,
  calculateMirroredStats,
  type DawnInfo,
  type DayKey,
  type Habit,
  type LockedQuest,
  type MirroredStats,
  type NewHabitInput,
  type Profile,
  type RankProgress,
  type RecallEligibility,
  type ReportQuestOptions,
  type UpdateHabitInput,
} from "../game";
import {
  completeQuestTimer,
  startQuestTimer,
  type ActiveTimer,
  type Proof,
} from "../proof";
import {
  createBackupFilename,
  serializeBackup,
  storage,
  type LifeLevelStore,
} from "../storage";

export interface SessionNotice {
  id: string;
  tone: "amber" | "sage" | "ember";
  message: string;
}

export interface ExportResult {
  filename: string;
  json: string;
}

export interface LifeLevelState {
  loading: boolean;
  error: string | null;
  profile: Profile | null;
  habits: Habit[];
  activeHabits: Habit[];
  retiredHabits: Habit[];
  canAddMoreHabits: boolean;
  quests: LockedQuest[];
  todayDayKey: DayKey;
  todayQuests: LockedQuest[];
  activeTodayQuests: LockedQuest[];
  daySatisfied: boolean;
  dawnInfo: DawnInfo;
  rankProgress: RankProgress | null;
  mirroredStats: MirroredStats;
  recallEligibility: RecallEligibility | null;
  recallEligibleQuests: LockedQuest[];
  activeTimers: ActiveTimer[];
  activeTimersByQuestId: ReadonlyMap<string, ActiveTimer>;
  systemNotices: string[];
  sessionNotices: SessionNotice[];
  now: Date;
}

export interface LifeLevelActions {
  awaken: (hunterName: string, initialHabits: NewHabitInput[]) => Promise<void>;
  reportQuestProgress: (
    questId: string,
    proof: Proof,
    options?: ReportQuestOptions,
  ) => Promise<void>;
  applyWeeklyRecall: (questId: string) => Promise<void>;
  addHabit: (input: NewHabitInput) => Promise<void>;
  editHabit: (habitId: string, updates: UpdateHabitInput) => Promise<void>;
  retireHabitById: (habitId: string) => Promise<void>;
  replaceHabitById: (
    retireHabitId: string,
    newHabitInput: NewHabitInput,
  ) => Promise<void>;
  startTimerForQuest: (quest: LockedQuest) => Promise<ActiveTimer>;
  cancelTimerForQuest: (questId: string) => Promise<void>;
  stopAndRecordTimer: (quest: LockedQuest, timer: ActiveTimer) => Promise<boolean>;
  exportBackupJson: () => Promise<ExportResult>;
  importBackupJson: (rawJson: string) => Promise<void>;
  dismissSessionNotice: (id: string) => void;
  refreshNow: () => Promise<void>;
}

function habitsChanged(before: readonly Habit[], after: readonly Habit[]): Habit[] {
  const beforeMap = new Map(before.map((h) => [h.id, h]));
  const changed: Habit[] = [];

  for (const habit of after) {
    const prev = beforeMap.get(habit.id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(habit)) {
      changed.push(habit);
    }
  }

  return changed;
}

function mergeQuests(
  existing: readonly LockedQuest[],
  updates: readonly LockedQuest[],
): LockedQuest[] {
  const byId = new Map(existing.map((q) => [q.id, q]));
  for (const quest of updates) {
    byId.set(quest.id, quest);
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      compareDayKeys(a.dayKey, b.dayKey) ||
      (a.lockedAt < b.lockedAt ? -1 : a.lockedAt > b.lockedAt ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function makeNoticeId(): string {
  return `notice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function useLifeLevel(store: LifeLevelStore = storage): LifeLevelState & LifeLevelActions {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [quests, setQuests] = useState<LockedQuest[]>([]);
  const [activeTimers, setActiveTimers] = useState<ActiveTimer[]>([]);
  const [sessionNotices, setSessionNotices] = useState<SessionNotice[]>([]);
  const [now, setNow] = useState<Date>(() => new Date());

  const profileRef = useRef<Profile | null>(profile);
  const habitsRef = useRef<Habit[]>(habits);
  const questsRef = useRef<LockedQuest[]>(quests);
  const timersRef = useRef<ActiveTimer[]>(activeTimers);
  const lastDayKeyRef = useRef<DayKey>(getDayKey(now));
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  profileRef.current = profile;
  habitsRef.current = habits;
  questsRef.current = quests;
  timersRef.current = activeTimers;

  const pushSessionNotice = useCallback(
    (message: string, tone: SessionNotice["tone"] = "amber") => {
      setSessionNotices((prev) => [{ id: makeNoticeId(), tone, message }, ...prev].slice(0, 4));
    },
    [],
  );

  const dismissSessionNotice = useCallback((id: string) => {
    setSessionNotices((prev) => prev.filter((item) => item.id !== id));
  }, []);

  /**
   * Synchronizes day locking against IndexedDB for the provided state snapshot.
   * Only writes to IndexedDB when rollover or newly locked quests actually occur.
   */
  const syncDayLockForState = useCallback(
    async (
      currentProfile: Profile | null,
      currentHabits: Habit[],
      currentQuests: LockedQuest[],
      currentTimers: ActiveTimer[],
      targetNow: Date,
    ) => {
      lastDayKeyRef.current = getDayKey(targetNow);

      if (!currentProfile) {
        setProfile(null);
        setHabits(currentHabits);
        setQuests(currentQuests);
        setActiveTimers(currentTimers);
        setNow(targetNow);
        return;
      }

      const lockResult = lockDay(currentHabits, currentQuests, targetNow);
      const existingQuestMap = new Map(currentQuests.map((q) => [q.id, q]));

      const questsToPersist: LockedQuest[] = [...lockResult.rolledOverQuests];
      for (const todayQuest of lockResult.quests) {
        if (!existingQuestMap.has(todayQuest.id)) {
          questsToPersist.push(todayQuest);
        }
      }

      const changedHabits = habitsChanged(currentHabits, lockResult.updatedHabits);
      const nextProfile: Profile =
        currentProfile.lastActiveDayKey === lockResult.dayKey
          ? currentProfile
          : { ...currentProfile, lastActiveDayKey: lockResult.dayKey };

      const profileChanged = nextProfile !== currentProfile;

      // Clean up stale timers belonging to rolled-over / already-resolved quests
      const mergedQuests =
        questsToPersist.length > 0
          ? mergeQuests(currentQuests, questsToPersist)
          : currentQuests;
      const mergedQuestMap = new Map(mergedQuests.map((q) => [q.id, q]));
      const staleTimers = currentTimers.filter((timer) => {
        const q = mergedQuestMap.get(timer.questId);
        return (
          timer.dayKey !== lockResult.dayKey ||
          !q ||
          q.status === "cleared" ||
          q.status === "missed"
        );
      });

      if (questsToPersist.length > 0) {
        await store.saveQuests(questsToPersist);
      }
      if (changedHabits.length > 0) {
        await store.saveHabits(changedHabits);
      }
      if (profileChanged) {
        await store.saveProfile(nextProfile);
      }
      if (staleTimers.length > 0) {
        await Promise.all(
          staleTimers.map((timer) => store.deleteActiveTimer(timer.questId)),
        );
      }

      const nextTimers =
        staleTimers.length > 0
          ? currentTimers.filter(
              (timer) => !staleTimers.some((stale) => stale.questId === timer.questId),
            )
          : currentTimers;

      setProfile(nextProfile);
      setHabits(lockResult.updatedHabits);
      setQuests(mergedQuests);
      setActiveTimers(nextTimers);
      setNow(targetNow);
    },
    [store],
  );

  const loadFromStorageAndSync = useCallback(async () => {
    try {
      const targetNow = new Date();
      const [loadedProfile, loadedHabits, loadedQuests, loadedTimers] =
        await Promise.all([
          store.getProfile(),
          store.getHabits(),
          store.getAllQuests(),
          store.getAllActiveTimers(),
        ]);

      await syncDayLockForState(
        loadedProfile,
        loadedHabits,
        loadedQuests,
        loadedTimers,
        targetNow,
      );
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load LifeLevel data.",
      );
    } finally {
      setLoading(false);
    }
  }, [store, syncDayLockForState]);

  const checkDayRollover = useCallback(async () => {
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const task = (async () => {
      const targetNow = new Date();
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        setNow(targetNow);
        lastDayKeyRef.current = getDayKey(targetNow);
        return;
      }

      await syncDayLockForState(
        currentProfile,
        habitsRef.current,
        questsRef.current,
        timersRef.current,
        targetNow,
      );
    })();

    syncInFlightRef.current = task;
    try {
      await task;
    } finally {
      syncInFlightRef.current = null;
    }
  }, [syncDayLockForState]);

  // Initial load on mount
  useEffect(() => {
    void loadFromStorageAndSync();
  }, [loadFromStorageAndSync]);

  // Re-check lockDay on visibilitychange and window focus
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkDayRollover();
      }
    };
    const handleFocus = () => {
      void checkDayRollover();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [checkDayRollover]);

  // Tick every second when satisfied (for live dawn countdown) or active timer;
  // otherwise every 15 seconds, and immediately trigger lockDay if crossing 04:00.
  const todayDayKey = useMemo(() => getDayKey(now), [now]);
  const activeHabits = useMemo(() => getActiveHabits(habits), [habits]);
  const retiredHabits = useMemo(() => getRetiredHabits(habits), [habits]);
  const activeHabitIdSet = useMemo(
    () => new Set(activeHabits.map((h) => h.id)),
    [activeHabits],
  );

  const todayQuests = useMemo(
    () => quests.filter((q) => q.dayKey === todayDayKey),
    [quests, todayDayKey],
  );
  const activeTodayQuests = useMemo(
    () => todayQuests.filter((q) => activeHabitIdSet.has(q.habitId)),
    [todayQuests, activeHabitIdSet],
  );
  const daySatisfied = useMemo(
    () => isDaySatisfied(activeTodayQuests),
    [activeTodayQuests],
  );

  useEffect(() => {
    const intervalMs = daySatisfied || activeTimers.length > 0 ? 1_000 : 15_000;
    const timerId = window.setInterval(() => {
      const nextNow = new Date();
      const nextDayKey = getDayKey(nextNow);
      if (nextDayKey !== lastDayKeyRef.current) {
        void checkDayRollover();
      } else {
        setNow(nextNow);
      }
    }, intervalMs);

    return () => window.clearInterval(timerId);
  }, [daySatisfied, activeTimers.length, checkDayRollover]);

  // Derived domain metrics (computed purely from src/game/)
  const dawnInfo = useMemo(() => getDawnInfo(now), [now]);
  const rankProgress = useMemo(
    () => (profile ? getRankProgress(profile.lifetimeExp) : null),
    [profile],
  );
  const mirroredStats = useMemo(
    () => calculateMirroredStats(habits, quests),
    [habits, quests],
  );
  const recallEligibility = useMemo(
    () => (profile ? getRecallEligibility(profile, quests, now) : null),
    [profile, quests, now],
  );
  const recallEligibleQuests = useMemo(() => {
    if (!recallEligibility || recallEligibility.eligibleQuestIds.length === 0) {
      return [];
    }
    const idSet = new Set(recallEligibility.eligibleQuestIds);
    return quests.filter((q) => idSet.has(q.id));
  }, [recallEligibility, quests]);

  const activeTimersByQuestId = useMemo(
    () => new Map(activeTimers.map((t) => [t.questId, t])),
    [activeTimers],
  );

  const systemNotices = useMemo(() => {
    const seen = new Set<string>();
    const notices: string[] = [];
    for (const quest of activeTodayQuests) {
      if (
        quest.systemNotice &&
        quest.status !== "cleared" &&
        !seen.has(quest.systemNotice)
      ) {
        seen.add(quest.systemNotice);
        notices.push(quest.systemNotice);
      }
    }
    return notices;
  }, [activeTodayQuests]);

  // Actions
  const awaken = useCallback(
    async (hunterName: string, initialHabits: NewHabitInput[]) => {
      if (initialHabits.length === 0) {
        throw new Error("Register at least one habit to awaken.");
      }
      const targetNow = new Date();
      const createdProfile = createProfile(hunterName, targetNow);
      const createdHabits: Habit[] = [];

      for (const input of initialHabits) {
        const habit = createHabit(input, createdHabits, targetNow);
        createdHabits.push(habit);
      }

      const lockResult = lockDay(createdHabits, [], targetNow);
      const finalProfile: Profile = {
        ...createdProfile,
        lastActiveDayKey: lockResult.dayKey,
      };

      await store.saveProfile(finalProfile);
      await store.saveHabits(lockResult.updatedHabits);
      await store.saveQuests(lockResult.quests);

      lastDayKeyRef.current = lockResult.dayKey;
      setProfile(finalProfile);
      setHabits(lockResult.updatedHabits);
      setQuests(lockResult.quests);
      setActiveTimers([]);
      setNow(targetNow);
      setError(null);
      pushSessionNotice(
        `Awakening complete. ${lockResult.quests.length} daily ${lockResult.quests.length === 1 ? "quest" : "quests"} locked until 04:00.`,
        "amber",
      );
    },
    [store, pushSessionNotice],
  );

  const reportQuestProgress = useCallback(
    async (questId: string, proof: Proof, options?: ReportQuestOptions) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error("No hunter profile loaded.");
      }

      const targetNow = new Date();
      // If day rolled over while sheet was open, sync first so stale quests are rolled over properly
      if (getDayKey(targetNow) !== lastDayKeyRef.current) {
        await checkDayRollover();
      }

      const latestProfile = profileRef.current;
      const quest = questsRef.current.find((q) => q.id === questId);
      if (!latestProfile || !quest) {
        throw new Error("Quest could not be found.");
      }

      const habit = habitsRef.current.find((h) => h.id === quest.habitId);
      if (!habit) {
        throw new Error("Associated habit could not be found.");
      }

      const result = reportQuest(
        quest,
        proof,
        latestProfile,
        habit,
        targetNow,
        options,
      );

      await Promise.all([
        store.saveQuest(result.quest),
        store.saveProfile(result.profile),
        store.saveHabit(result.habit),
      ]);

      // Clear any active timer on this quest once it reaches full clear
      let nextTimers = timersRef.current;
      if (
        result.quest.status === "cleared" &&
        nextTimers.some((t) => t.questId === questId)
      ) {
        await store.deleteActiveTimer(questId);
        nextTimers = nextTimers.filter((t) => t.questId !== questId);
        setActiveTimers(nextTimers);
      }

      setProfile(result.profile);
      setHabits((prev) =>
        prev.map((h) => (h.id === result.habit.id ? result.habit : h)),
      );
      setQuests((prev) => mergeQuests(prev, [result.quest]));
      setNow(targetNow);

      if (result.rankChanged) {
        const nextTier = getRankProgress(result.profile.lifetimeExp).current;
        pushSessionNotice(
          `Rank ascended: ${result.previousRank} → ${nextTier.code} ${nextTier.title} (+${result.expDelta} EXP).`,
          "amber",
        );
      } else if (result.mendedFracture) {
        pushSessionNotice(
          `Fracture mended on "${result.quest.habitName}". Streak holds at ${result.habit.streak.current}d (+${result.expDelta} EXP).`,
          "sage",
        );
      } else if (result.quest.status === "cleared") {
        pushSessionNotice(
          `Quest cleared: "${result.quest.habitName}" (+${result.expDelta} EXP).`,
          "sage",
        );
      } else if (result.expDelta > 0) {
        pushSessionNotice(
          `Partial progress logged on "${result.quest.habitName}" (+${result.expDelta} EXP).`,
          "amber",
        );
      }
    },
    [store, checkDayRollover, pushSessionNotice],
  );

  const applyWeeklyRecall = useCallback(
    async (questId: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error("No hunter profile loaded.");
      }

      const targetNow = new Date();
      const quest = questsRef.current.find((q) => q.id === questId);
      if (!quest) {
        throw new Error("Eligible quest not found.");
      }

      const habit = habitsRef.current.find((h) => h.id === quest.habitId);
      if (!habit) {
        throw new Error("Habit for recalled quest not found.");
      }

      const result = applyRecall(quest, currentProfile, habit, targetNow);

      await Promise.all([
        store.saveQuest(result.quest),
        store.saveProfile(result.profile),
        store.saveHabit(result.habit),
      ]);

      setProfile(result.profile);
      setHabits((prev) =>
        prev.map((h) => (h.id === result.habit.id ? result.habit : h)),
      );
      setQuests((prev) => mergeQuests(prev, [result.quest]));
      setNow(targetNow);

      if (result.rankChanged) {
        const nextTier = getRankProgress(result.profile.lifetimeExp).current;
        pushSessionNotice(
          `Recall applied to "${result.quest.habitName}" (+${result.expDelta} EXP). Rank ascended to ${nextTier.code} ${nextTier.title}.`,
          "amber",
        );
      } else {
        pushSessionNotice(
          `Weekly Recall applied to "${result.quest.habitName}" (+${result.expDelta} EXP). Fracture mended.`,
          "sage",
        );
      }
    },
    [store, pushSessionNotice],
  );

  const addHabit = useCallback(
    async (input: NewHabitInput) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error("Awaken before adding habits.");
      }
      const targetNow = new Date();
      const newHabit = createHabit(input, habitsRef.current, targetNow);
      const nextHabits = [...habitsRef.current, newHabit];

      await store.saveHabit(newHabit);
      await syncDayLockForState(
        currentProfile,
        nextHabits,
        questsRef.current,
        timersRef.current,
        targetNow,
      );
      pushSessionNotice(
        `Registered "${newHabit.name}" and locked today's quest.`,
        "amber",
      );
    },
    [store, syncDayLockForState, pushSessionNotice],
  );

  const editHabit = useCallback(
    async (habitId: string, updates: UpdateHabitInput) => {
      const existing = habitsRef.current.find((h) => h.id === habitId);
      if (!existing) {
        throw new Error("Habit not found.");
      }

      const updated = updateHabit(existing, updates);
      await store.saveHabit(updated);

      setHabits((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
      pushSessionNotice(
        `Updated "${updated.name}". Target changes take effect at next dawn (04:00).`,
        "amber",
      );
    },
    [store, pushSessionNotice],
  );

  const retireHabitById = useCallback(
    async (habitId: string) => {
      const existing = habitsRef.current.find((h) => h.id === habitId);
      if (!existing) {
        throw new Error("Habit not found.");
      }
      const targetNow = new Date();
      const retired = retireHabit(existing, targetNow);

      await store.saveHabit(retired);

      // Remove any running timer belonging to the retired habit
      const timersToDrop = timersRef.current.filter((t) => t.habitId === habitId);
      if (timersToDrop.length > 0) {
        await Promise.all(
          timersToDrop.map((t) => store.deleteActiveTimer(t.questId)),
        );
        setActiveTimers((prev) => prev.filter((t) => t.habitId !== habitId));
      }

      setHabits((prev) => prev.map((h) => (h.id === retired.id ? retired : h)));
      pushSessionNotice(
        `Retired "${retired.name}". Historical logs and EXP remain intact.`,
        "amber",
      );
    },
    [store, pushSessionNotice],
  );

  const replaceHabitById = useCallback(
    async (retireHabitId: string, newHabitInput: NewHabitInput) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error("Awaken before replacing habits.");
      }
      const targetNow = new Date();
      const result = replaceHabit(
        habitsRef.current,
        retireHabitId,
        newHabitInput,
        targetNow,
      );

      await store.saveHabits([result.retiredHabit, result.createdHabit]);

      // Remove any running timer belonging to the retired habit
      const timersToDrop = timersRef.current.filter(
        (t) => t.habitId === retireHabitId,
      );
      let remainingTimers = timersRef.current;
      if (timersToDrop.length > 0) {
        await Promise.all(
          timersToDrop.map((t) => store.deleteActiveTimer(t.questId)),
        );
        remainingTimers = remainingTimers.filter(
          (t) => t.habitId !== retireHabitId,
        );
      }

      await syncDayLockForState(
        currentProfile,
        result.habits,
        questsRef.current,
        remainingTimers,
        targetNow,
      );
      pushSessionNotice(
        `Retired "${result.retiredHabit.name}" and locked "${result.createdHabit.name}" for today.`,
        "amber",
      );
    },
    [store, syncDayLockForState, pushSessionNotice],
  );

  const startTimerForQuest = useCallback(
    async (quest: LockedQuest): Promise<ActiveTimer> => {
      const targetNow = new Date();
      const timer = startQuestTimer(quest, targetNow);
      await store.saveActiveTimer(timer);
      setActiveTimers((prev) => [
        ...prev.filter((t) => t.questId !== timer.questId),
        timer,
      ]);
      setNow(targetNow);
      return timer;
    },
    [store],
  );

  const cancelTimerForQuest = useCallback(
    async (questId: string) => {
      await store.deleteActiveTimer(questId);
      setActiveTimers((prev) => prev.filter((t) => t.questId !== questId));
    },
    [store],
  );

  const stopAndRecordTimer = useCallback(
    async (quest: LockedQuest, timer: ActiveTimer): Promise<boolean> => {
      const stoppedAt = new Date();
      const proof = completeQuestTimer(timer, stoppedAt);
      await store.deleteActiveTimer(timer.questId);
      setActiveTimers((prev) => prev.filter((t) => t.questId !== timer.questId));

      if (!proof) {
        pushSessionNotice(
          `Timer discarded for "${quest.habitName}" (under 1 full minute elapsed).`,
          "ember",
        );
        return false;
      }

      await reportQuestProgress(quest.id, proof, { mode: "increment" });
      return true;
    },
    [store, reportQuestProgress, pushSessionNotice],
  );

  const exportBackupJson = useCallback(async (): Promise<ExportResult> => {
    const targetNow = new Date();
    const payload = await store.exportBackup(targetNow);
    const json = serializeBackup(payload, true);
    const filename = createBackupFilename(targetNow);
    return { filename, json };
  }, [store]);

  const importBackupJson = useCallback(
    async (rawJson: string): Promise<void> => {
      await store.importBackup(rawJson);
      const targetNow = new Date();
      const [loadedProfile, loadedHabits, loadedQuests, loadedTimers] =
        await Promise.all([
          store.getProfile(),
          store.getHabits(),
          store.getAllQuests(),
          store.getAllActiveTimers(),
        ]);

      await syncDayLockForState(
        loadedProfile,
        loadedHabits,
        loadedQuests,
        loadedTimers,
        targetNow,
      );
      setError(null);
      if (loadedProfile) {
        const tier = getRankProgress(loadedProfile.lifetimeExp).current;
        pushSessionNotice(
          `Backup restored for ${loadedProfile.name} — Rank ${tier.code} ${tier.title} (${loadedProfile.lifetimeExp} EXP).`,
          "sage",
        );
      } else {
        pushSessionNotice("Backup restored (unawakened state).", "amber");
      }
    },
    [store, syncDayLockForState, pushSessionNotice],
  );

  return {
    loading,
    error,
    profile,
    habits,
    activeHabits,
    retiredHabits,
    canAddMoreHabits: canAddHabit(habits),
    quests,
    todayDayKey,
    todayQuests,
    activeTodayQuests,
    daySatisfied,
    dawnInfo,
    rankProgress,
    mirroredStats,
    recallEligibility,
    recallEligibleQuests,
    activeTimers,
    activeTimersByQuestId,
    systemNotices,
    sessionNotices,
    now,
    awaken,
    reportQuestProgress,
    applyWeeklyRecall,
    addHabit,
    editHabit,
    retireHabitById,
    replaceHabitById,
    startTimerForQuest,
    cancelTimerForQuest,
    stopAndRecordTimer,
    exportBackupJson,
    importBackupJson,
    dismissSessionNotice,
    refreshNow: checkDayRollover,
  };
}
