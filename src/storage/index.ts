import {
  BACKUP_SCHEMA_VERSION,
  type BackupPayload,
  type DayKey,
  type Habit,
  type LockedQuest,
  type Profile,
} from "../game/types";
import type { ActiveTimer } from "../proof/types";
import {
  BackupValidationError,
  createBackupFilename,
  parseBackupJson,
  serializeBackup,
  validateBackupPayload,
} from "./backup";
import {
  ALL_STORE_NAMES,
  DB_VERSION,
  DEFAULT_DB_NAME,
  INDEX_NAMES,
  STORE_NAMES,
  openDatabase,
  requestToPromise,
  runReadTransaction,
  runWriteTransaction,
} from "./db";

export {
  BackupValidationError,
  DB_VERSION,
  DEFAULT_DB_NAME,
  STORE_NAMES,
  createBackupFilename,
  parseBackupJson,
  serializeBackup,
  validateBackupPayload,
};

const HUNTER_PROFILE_ID: Profile["id"] = "hunter";

/**
 * Persistence contract implemented by IndexedDB storage in `src/storage/`.
 * Downstream storage and UI modules code against this interface.
 */
export interface LifeLevelStore {
  getProfile(): Promise<Profile | null>;
  saveProfile(profile: Profile): Promise<void>;

  getHabits(): Promise<Habit[]>;
  getActiveHabits(): Promise<Habit[]>;
  getHabitById(id: string): Promise<Habit | null>;
  saveHabit(habit: Habit): Promise<void>;
  saveHabits(habits: Habit[]): Promise<void>;

  getQuestsForDay(dayKey: DayKey): Promise<LockedQuest[]>;
  getQuestsForHabit(habitId: string): Promise<LockedQuest[]>;
  getAllQuests(): Promise<LockedQuest[]>;
  getQuestById(id: string): Promise<LockedQuest | null>;
  saveQuest(quest: LockedQuest): Promise<void>;
  saveQuests(quests: LockedQuest[]): Promise<void>;

  getActiveTimer(questId: string): Promise<ActiveTimer | null>;
  getAllActiveTimers(): Promise<ActiveTimer[]>;
  saveActiveTimer(timer: ActiveTimer): Promise<void>;
  deleteActiveTimer(questId: string): Promise<void>;

  /** Writes every change in one read-write transaction: all of it lands, or none of it. */
  commit(changes: StoreChanges): Promise<void>;

  exportBackup(now?: Date): Promise<BackupPayload>;
  importBackup(payload: unknown): Promise<BackupPayload>;

  clearAll(): Promise<void>;
  close(): void;
}

export interface StoreChanges {
  profile?: Profile;
  habits?: readonly Habit[];
  quests?: readonly LockedQuest[];
  timers?: readonly ActiveTimer[];
  deleteTimerIds?: readonly string[];
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortHabits(habits: Habit[]): Habit[] {
  return [...habits].sort(
    (a, b) => compareStrings(a.createdAt, b.createdAt) || compareStrings(a.id, b.id),
  );
}

function sortQuests(quests: LockedQuest[]): LockedQuest[] {
  return [...quests].sort(
    (a, b) =>
      compareStrings(a.dayKey, b.dayKey) ||
      compareStrings(a.lockedAt, b.lockedAt) ||
      compareStrings(a.id, b.id),
  );
}

function sortTimers(timers: ActiveTimer[]): ActiveTimer[] {
  return [...timers].sort(
    (a, b) =>
      compareStrings(a.startedAt, b.startedAt) ||
      compareStrings(a.questId, b.questId),
  );
}

/**
 * Creates an IndexedDB-backed LifeLevelStore instance scoped to `dbName`.
 * Connections are opened lazily on first operation and can be closed cleanly.
 */
export function createStorage(
  dbName: string = DEFAULT_DB_NAME,
): LifeLevelStore {
  let openGeneration = 0;
  let dbPromise: Promise<IDBDatabase> | null = null;
  let dbInstance: IDBDatabase | null = null;

  const getDb = (): Promise<IDBDatabase> => {
    if (dbInstance) {
      return Promise.resolve(dbInstance);
    }
    if (!dbPromise) {
      const generation = ++openGeneration;
      dbPromise = openDatabase(dbName, DB_VERSION)
        .then((db) => {
          if (generation !== openGeneration) {
            db.close();
            throw new Error(
              `IndexedDB database "${dbName}" was closed before open completed.`,
            );
          }
          dbInstance = db;
          db.onversionchange = () => {
            db.close();
            if (dbInstance === db) {
              dbInstance = null;
              dbPromise = null;
            }
          };
          return db;
        })
        .catch((err) => {
          if (generation === openGeneration) {
            dbPromise = null;
            dbInstance = null;
          }
          throw err;
        });
    }
    return dbPromise;
  };

  return {
    async getProfile(): Promise<Profile | null> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.profile, async (tx) => {
        const result = await requestToPromise<Profile | undefined>(
          tx.objectStore(STORE_NAMES.profile).get(HUNTER_PROFILE_ID),
        );
        return result ?? null;
      });
    },

    async saveProfile(profile: Profile): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.profile, (tx) => {
        tx.objectStore(STORE_NAMES.profile).put(profile);
      });
    },

    async getHabits(): Promise<Habit[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.habits, async (tx) => {
        const rows = await requestToPromise<Habit[]>(
          tx.objectStore(STORE_NAMES.habits).getAll(),
        );
        return sortHabits(rows);
      });
    },

    async getActiveHabits(): Promise<Habit[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.habits, async (tx) => {
        const rows = await requestToPromise<Habit[]>(
          tx
            .objectStore(STORE_NAMES.habits)
            .index(INDEX_NAMES.habitsByStatus)
            .getAll("active"),
        );
        return sortHabits(rows);
      });
    },

    async getHabitById(id: string): Promise<Habit | null> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.habits, async (tx) => {
        const row = await requestToPromise<Habit | undefined>(
          tx.objectStore(STORE_NAMES.habits).get(id),
        );
        return row ?? null;
      });
    },

    async saveHabit(habit: Habit): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.habits, (tx) => {
        tx.objectStore(STORE_NAMES.habits).put(habit);
      });
    },

    async saveHabits(habits: Habit[]): Promise<void> {
      if (habits.length === 0) {
        return;
      }
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.habits, (tx) => {
        const store = tx.objectStore(STORE_NAMES.habits);
        for (const habit of habits) {
          store.put(habit);
        }
      });
    },

    async getQuestsForDay(dayKey: DayKey): Promise<LockedQuest[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.quests, async (tx) => {
        const rows = await requestToPromise<LockedQuest[]>(
          tx
            .objectStore(STORE_NAMES.quests)
            .index(INDEX_NAMES.questsByDayKey)
            .getAll(dayKey),
        );
        return sortQuests(rows);
      });
    },

    async getQuestsForHabit(habitId: string): Promise<LockedQuest[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.quests, async (tx) => {
        const rows = await requestToPromise<LockedQuest[]>(
          tx
            .objectStore(STORE_NAMES.quests)
            .index(INDEX_NAMES.questsByHabitId)
            .getAll(habitId),
        );
        return sortQuests(rows);
      });
    },

    async getAllQuests(): Promise<LockedQuest[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.quests, async (tx) => {
        const rows = await requestToPromise<LockedQuest[]>(
          tx.objectStore(STORE_NAMES.quests).getAll(),
        );
        return sortQuests(rows);
      });
    },

    async getQuestById(id: string): Promise<LockedQuest | null> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.quests, async (tx) => {
        const row = await requestToPromise<LockedQuest | undefined>(
          tx.objectStore(STORE_NAMES.quests).get(id),
        );
        return row ?? null;
      });
    },

    async saveQuest(quest: LockedQuest): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.quests, (tx) => {
        tx.objectStore(STORE_NAMES.quests).put(quest);
      });
    },

    async saveQuests(quests: LockedQuest[]): Promise<void> {
      if (quests.length === 0) {
        return;
      }
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.quests, (tx) => {
        const store = tx.objectStore(STORE_NAMES.quests);
        for (const quest of quests) {
          store.put(quest);
        }
      });
    },

    async getActiveTimer(questId: string): Promise<ActiveTimer | null> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.activeTimers, async (tx) => {
        const row = await requestToPromise<ActiveTimer | undefined>(
          tx.objectStore(STORE_NAMES.activeTimers).get(questId),
        );
        return row ?? null;
      });
    },

    async getAllActiveTimers(): Promise<ActiveTimer[]> {
      const db = await getDb();
      return runReadTransaction(db, STORE_NAMES.activeTimers, async (tx) => {
        const rows = await requestToPromise<ActiveTimer[]>(
          tx.objectStore(STORE_NAMES.activeTimers).getAll(),
        );
        return sortTimers(rows);
      });
    },

    async saveActiveTimer(timer: ActiveTimer): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.activeTimers, (tx) => {
        tx.objectStore(STORE_NAMES.activeTimers).put(timer);
      });
    },

    async deleteActiveTimer(questId: string): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, STORE_NAMES.activeTimers, (tx) => {
        tx.objectStore(STORE_NAMES.activeTimers).delete(questId);
      });
    },

    async commit(changes: StoreChanges): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, ALL_STORE_NAMES, (tx) => {
        if (changes.profile) {
          tx.objectStore(STORE_NAMES.profile).put(changes.profile);
        }
        const habitsStore = tx.objectStore(STORE_NAMES.habits);
        for (const habit of changes.habits ?? []) {
          habitsStore.put(habit);
        }
        const questsStore = tx.objectStore(STORE_NAMES.quests);
        for (const quest of changes.quests ?? []) {
          questsStore.put(quest);
        }
        const timersStore = tx.objectStore(STORE_NAMES.activeTimers);
        for (const timer of changes.timers ?? []) {
          timersStore.put(timer);
        }
        for (const questId of changes.deleteTimerIds ?? []) {
          timersStore.delete(questId);
        }
      });
    },

    async exportBackup(now: Date = new Date()): Promise<BackupPayload> {
      if (Number.isNaN(now.getTime())) {
        throw new Error("Cannot export backup with an invalid Date.");
      }

      const db = await getDb();
      return runReadTransaction(db, ALL_STORE_NAMES, async (tx) => {
        const [profile, habits, quests, activeTimers] = await Promise.all([
          requestToPromise<Profile | undefined>(
            tx.objectStore(STORE_NAMES.profile).get(HUNTER_PROFILE_ID),
          ),
          requestToPromise<Habit[]>(
            tx.objectStore(STORE_NAMES.habits).getAll(),
          ),
          requestToPromise<LockedQuest[]>(
            tx.objectStore(STORE_NAMES.quests).getAll(),
          ),
          requestToPromise<ActiveTimer[]>(
            tx.objectStore(STORE_NAMES.activeTimers).getAll(),
          ),
        ]);

        return {
          schemaVersion: BACKUP_SCHEMA_VERSION,
          app: "LifeLevel",
          exportedAt: now.toISOString(),
          profile: profile ?? null,
          habits: sortHabits(habits),
          quests: sortQuests(quests),
          activeTimers: sortTimers(activeTimers),
        };
      });
    },

    async importBackup(payload: unknown): Promise<BackupPayload> {
      const validated =
        typeof payload === "string"
          ? parseBackupJson(payload)
          : validateBackupPayload(payload);

      const db = await getDb();
      await runWriteTransaction(db, ALL_STORE_NAMES, (tx) => {
        const profileStore = tx.objectStore(STORE_NAMES.profile);
        const habitsStore = tx.objectStore(STORE_NAMES.habits);
        const questsStore = tx.objectStore(STORE_NAMES.quests);
        const timersStore = tx.objectStore(STORE_NAMES.activeTimers);

        profileStore.clear();
        habitsStore.clear();
        questsStore.clear();
        timersStore.clear();

        if (validated.profile !== null) {
          profileStore.put(validated.profile);
        }

        for (const habit of validated.habits) {
          habitsStore.put(habit);
        }

        for (const quest of validated.quests) {
          questsStore.put(quest);
        }

        for (const timer of validated.activeTimers ?? []) {
          timersStore.put(timer);
        }
      });

      return validated;
    },

    async clearAll(): Promise<void> {
      const db = await getDb();
      await runWriteTransaction(db, ALL_STORE_NAMES, (tx) => {
        for (const storeName of ALL_STORE_NAMES) {
          tx.objectStore(storeName).clear();
        }
      });
    },

    close(): void {
      openGeneration += 1;
      if (dbInstance) {
        dbInstance.close();
        dbInstance = null;
        dbPromise = null;
        return;
      }

      dbPromise = null;
    },
  };
}

export const storage: LifeLevelStore = createStorage();
