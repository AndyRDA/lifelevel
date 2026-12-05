import {
  applyRecall,
  createHabit,
  createProfile,
  getDayKey,
  getRankForExp,
  lockDay,
  replaceHabit,
  reportQuest,
  retireHabit,
  updateHabit,
  type DayKey,
  type Habit,
  type LockedQuest,
  type NewHabitInput,
  type Profile,
  type Proof,
  type QuestResolution,
  type ReportMode,
  type UpdateHabitInput,
} from "../game";
import { completeQuestTimer, startQuestTimer } from "../proof/timer";
import { createBackupFilename, serializeBackup } from "../storage/backup";
import { sortState, type LifeLevelStore, type SavedState, type StoreChanges } from "../storage/store";

export interface SessionNotice {
  id: number;
  tone: "amber" | "sage" | "ember";
  message: string;
}

export interface SessionState extends SavedState {
  status: "loading" | "ready" | "error";
  error: string | null;
  dayKey: DayKey;
  notices: SessionNotice[];
}

type Notice = Omit<SessionNotice, "id">;

interface Mutation<T = void> {
  changes: StoreChanges;
  notice?: Notice;
  result?: T;
}

const MAX_NOTICES = 4;

function upsert<T>(list: readonly T[], updates: readonly T[] | undefined, key: (item: T) => string): T[] {
  if (!updates?.length) {
    return list as T[];
  }
  const pending = new Map(updates.map((item) => [key(item), item]));
  const merged = list.map((item) => {
    const replacement = pending.get(key(item));
    pending.delete(key(item));
    return replacement ?? item;
  });
  return [...merged, ...pending.values()];
}

function applyChanges(data: SavedState, changes: StoreChanges): SavedState {
  const deleted = new Set(changes.deleteTimerIds);
  const timers = upsert(data.timers, changes.timers, (timer) => timer.questId);
  return {
    profile: changes.profile ?? data.profile,
    habits: upsert(data.habits, changes.habits, (habit) => habit.id),
    quests: upsert(data.quests, changes.quests, (quest) => quest.id),
    timers: deleted.size > 0 ? timers.filter((timer) => !deleted.has(timer.questId)) : timers,
  };
}

function mergeChanges(...all: StoreChanges[]): StoreChanges {
  return {
    profile: all.findLast((changes) => changes.profile)?.profile,
    habits: all.flatMap((changes) => changes.habits ?? []),
    quests: all.flatMap((changes) => changes.quests ?? []),
    timers: all.flatMap((changes) => changes.timers ?? []),
    deleteTimerIds: all.flatMap((changes) => changes.deleteTimerIds ?? []),
  };
}

function isEmpty(changes: StoreChanges): boolean {
  return (
    !changes.profile &&
    !changes.habits?.length &&
    !changes.quests?.length &&
    !changes.timers?.length &&
    !changes.deleteTimerIds?.length
  );
}

/** Rolls the day over: misses earlier open quests, locks today's, and drops timers that can no longer report. */
function lockChanges(data: SavedState, now: Date): StoreChanges {
  if (!data.profile) {
    return {};
  }
  const result = lockDay(data.habits, data.quests, now);
  const quests = [...result.missedQuests, ...result.lockedQuests];
  const questsById = new Map(applyChanges(data, { quests }).quests.map((quest) => [quest.id, quest]));
  const deleteTimerIds = data.timers
    .filter((timer) => {
      const quest = questsById.get(timer.questId);
      return timer.dayKey !== result.dayKey || !quest || quest.status === "cleared";
    })
    .map((timer) => timer.questId);
  return {
    habits: result.habits.filter((habit, index) => habit !== data.habits[index]),
    quests,
    deleteTimerIds,
  };
}

function requireProfile(data: SavedState): Profile {
  if (!data.profile) {
    throw new Error("No hunter profile loaded.");
  }
  return data.profile;
}

function findQuest(data: SavedState, questId: string): LockedQuest {
  const quest = data.quests.find((q) => q.id === questId);
  if (!quest) {
    throw new Error("Quest could not be found.");
  }
  return quest;
}

function findHabit(data: SavedState, habitId: string): Habit {
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit) {
    throw new Error("Habit could not be found.");
  }
  return habit;
}

function timerIdsForHabit(data: SavedState, habitId: string): string[] {
  return data.timers.filter((timer) => timer.habitId === habitId).map((timer) => timer.questId);
}

function resolutionNotice(result: QuestResolution, recalled: boolean): Notice {
  const name = `"${result.quest.habitName}"`;
  const exp = `+${result.expDelta} EXP`;
  if (result.rank !== result.previousRank) {
    return {
      tone: "amber",
      message: `Rank ascended: ${result.previousRank.code} → ${result.rank.code} ${result.rank.title} (${exp}).`,
    };
  }
  if (result.mendedFracture) {
    return {
      tone: "sage",
      message: `Fracture mended on ${name}. Streak holds at ${result.habit.streak.current}d (${exp}).`,
    };
  }
  if (recalled) {
    return { tone: "sage", message: `Weekly Recall cleared ${name} (${exp}).` };
  }
  if (result.expDelta === 0 && result.quest.status === "cleared") {
    return {
      tone: "amber",
      message: `Extra logged on ${name} (${result.quest.reportedAmount} total, no additional EXP).`,
    };
  }
  if (result.quest.status === "cleared") {
    return { tone: "sage", message: `Quest cleared: ${name} (${exp}).` };
  }
  return { tone: "amber", message: `Partial progress logged on ${name} (${exp}).` };
}

function restoredNotice(data: SavedState): Notice {
  if (!data.profile) {
    return { tone: "amber", message: "Backup restored (unawakened state)." };
  }
  const { name, lifetimeExp } = data.profile;
  const rank = getRankForExp(lifetimeExp);
  return {
    tone: "sage",
    message: `Backup restored for ${name} — Rank ${rank.code} ${rank.title} (${lifetimeExp} EXP).`,
  };
}

export type Session = ReturnType<typeof createSession>;

/**
 * Owns the app state. Actions run one at a time: each rolls the day over, applies itself, locks any
 * quest it made due, commits all of that in one transaction, and only then publishes, so the
 * screen never shows a state that failed to save.
 */
export function createSession(store: LifeLevelStore, clock: () => Date = () => new Date()) {
  let state: SessionState = {
    status: "loading",
    error: null,
    profile: null,
    habits: [],
    quests: [],
    timers: [],
    dayKey: getDayKey(clock()),
    notices: [],
  };
  const listeners = new Set<() => void>();
  let queue: Promise<unknown> = Promise.resolve();
  let nextNoticeId = 1;

  function publish(next: Partial<SessionState>, notice?: Notice) {
    const merged = { ...state, ...next };
    state = notice
      ? { ...merged, notices: [{ id: nextNoticeId++, ...notice }, ...merged.notices].slice(0, MAX_NOTICES) }
      : merged;
    listeners.forEach((listener) => listener());
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  }

  async function settle(data: SavedState, changes: StoreChanges, now: Date, notice?: Notice) {
    const dayKey = getDayKey(now);
    if (isEmpty(changes) && !notice && state.status === "ready" && state.dayKey === dayKey) {
      return;
    }
    if (!isEmpty(changes)) {
      await store.commit(changes);
    }
    publish({ ...sortState(data), status: "ready", error: null, dayKey }, notice);
  }

  function mutate<T = void>(action: (data: SavedState, now: Date) => Mutation<T>): Promise<T> {
    return enqueue(async () => {
      const now = clock();
      const rollover = lockChanges(state, now);
      const rolled = applyChanges(state, rollover);
      const { changes, notice, result } = action(rolled, now);
      const acted = applyChanges(rolled, changes);
      const relock = lockChanges(acted, now);
      await settle(applyChanges(acted, relock), mergeChanges(rollover, changes, relock), now, notice);
      return result as T;
    });
  }

  function loadFrom(read: () => Promise<SavedState>, notice?: (data: SavedState) => Notice) {
    return enqueue(async () => {
      const loaded = await read();
      const now = clock();
      const changes = lockChanges(loaded, now);
      const data = applyChanges(loaded, changes);
      await settle(data, changes, now, notice?.(data));
    });
  }

  function report(questId: string, proof: Proof, mode: ReportMode, stoppingTimer: boolean) {
    return mutate<QuestResolution>((data, now) => {
      const quest = findQuest(data, questId);
      const result = reportQuest(quest, proof, requireProfile(data), findHabit(data, quest.habitId), now, mode);
      const dropTimer =
        stoppingTimer ||
        (result.quest.status === "cleared" && data.timers.some((timer) => timer.questId === questId));
      return {
        changes: {
          profile: result.profile,
          habits: [result.habit],
          quests: [result.quest],
          deleteTimerIds: dropTimer ? [questId] : [],
        },
        notice: resolutionNotice(result, false),
        result,
      };
    });
  }

  return {
    getState: () => state,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    load() {
      publish({ status: "loading", error: null });
      return loadFrom(() => store.load()).catch((err: unknown) => {
        publish({ status: "error", error: err instanceof Error ? err.message : String(err) });
      });
    },

    /** Locks the new day if dawn has passed since the last action; otherwise does nothing. */
    refresh: () =>
      mutate(() => ({ changes: {} })).catch((err: unknown) => {
        publish({ error: err instanceof Error ? err.message : String(err) });
      }),

    awaken: (hunterName: string, inputs: readonly NewHabitInput[]) =>
      mutate((data, now) => {
        if (data.profile) {
          throw new Error("This hunter has already awakened.");
        }
        if (inputs.length === 0) {
          throw new Error("Register at least one habit to awaken.");
        }
        const habits: Habit[] = [];
        for (const input of inputs) {
          habits.push(createHabit(input, habits, now));
        }
        const count = habits.length;
        return {
          changes: { profile: createProfile(hunterName, now), habits },
          notice: {
            tone: "amber",
            message: `Awakening complete. ${count} daily ${count === 1 ? "quest" : "quests"} locked until 04:00.`,
          },
        };
      }),

    report: (questId: string, proof: Proof, mode: ReportMode = "total") =>
      report(questId, proof, mode, false),

    recall: (questId: string) =>
      mutate((data, now) => {
        const quest = findQuest(data, questId);
        const result = applyRecall(quest, requireProfile(data), findHabit(data, quest.habitId), now);
        return {
          changes: { profile: result.profile, habits: [result.habit], quests: [result.quest] },
          notice: resolutionNotice(result, true),
        };
      }),

    addHabit: (input: NewHabitInput) =>
      mutate((data, now) => {
        requireProfile(data);
        const habit = createHabit(input, data.habits, now);
        return {
          changes: { habits: [habit] },
          notice: { tone: "amber", message: `Registered "${habit.name}" and locked today's quest.` },
        };
      }),

    editHabit: (habitId: string, updates: UpdateHabitInput) =>
      mutate((data) => {
        const habit = updateHabit(findHabit(data, habitId), updates);
        return {
          changes: { habits: [habit] },
          notice: {
            tone: "amber",
            message: `Updated "${habit.name}". Target changes take effect at next dawn (04:00).`,
          },
        };
      }),

    retireHabit: (habitId: string) =>
      mutate((data, now) => {
        const habit = retireHabit(findHabit(data, habitId), now);
        return {
          changes: { habits: [habit], deleteTimerIds: timerIdsForHabit(data, habitId) },
          notice: { tone: "amber", message: `Retired "${habit.name}". Historical logs and EXP remain intact.` },
        };
      }),

    replaceHabit: (retireHabitId: string, input: NewHabitInput) =>
      mutate((data, now) => {
        const { retired, created } = replaceHabit(data.habits, retireHabitId, input, now);
        return {
          changes: { habits: [retired, created], deleteTimerIds: timerIdsForHabit(data, retireHabitId) },
          notice: { tone: "amber", message: `Retired "${retired.name}" and locked "${created.name}" for today.` },
        };
      }),

    startTimer: (questId: string) =>
      mutate((data, now) => ({ changes: { timers: [startQuestTimer(findQuest(data, questId), now)] } })),

    cancelTimer: (questId: string) => mutate(() => ({ changes: { deleteTimerIds: [questId] } })),

    /**
     * Logs the elapsed whole minutes and removes the timer in the same commit, so a report that
     * fails leaves the timer running. Resolves false when under a minute was discarded instead.
     */
    async stopTimer(questId: string): Promise<QuestResolution | false> {
      const timer = state.timers.find((t) => t.questId === questId);
      if (!timer) {
        throw new Error("No timer is running for this quest.");
      }
      const proof = completeQuestTimer(timer, clock());
      if (proof) {
        return report(questId, proof, "increment", true);
      }
      await mutate((data) => ({
        changes: { deleteTimerIds: [questId] },
        notice: {
          tone: "ember",
          message: `Timer discarded for "${findQuest(data, questId).habitName}" (under 1 full minute elapsed).`,
        },
      }));
      return false;
    },

    exportBackup: () =>
      enqueue(async () => {
        const now = clock();
        const payload = await store.exportBackup(now);
        return { filename: createBackupFilename(now), json: serializeBackup(payload) };
      }),

    importBackup: (json: string) => loadFrom(() => store.importBackup(json), restoredNotice),

    dismissNotice(id: number) {
      publish({ notices: state.notices.filter((notice) => notice.id !== id) });
    },
  };
}
