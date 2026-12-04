import type { ActiveTimer, Habit, LockedQuest, Profile } from "../game/types";
import { BACKUP_SCHEMA_VERSION, parseBackupJson, type BackupPayload } from "./backup";

const DB_NAME = "lifelevel-db";
const DB_VERSION = 1;
const PROFILE_ID: Profile["id"] = "hunter";
const STORES = ["profile", "habits", "quests", "activeTimers"] as const;
type StoreName = (typeof STORES)[number];

export interface SavedState {
  profile: Profile | null;
  habits: Habit[];
  quests: LockedQuest[];
  timers: ActiveTimer[];
}

export interface StoreChanges {
  profile?: Profile;
  habits?: readonly Habit[];
  quests?: readonly LockedQuest[];
  timers?: readonly ActiveTimer[];
  deleteTimerIds?: readonly string[];
}

export interface LifeLevelStore {
  load(): Promise<SavedState>;
  /** Writes every change in one read-write transaction: all of it lands, or none of it. */
  commit(changes: StoreChanges): Promise<void>;
  exportBackup(now: Date): Promise<BackupPayload>;
  /** Validates the whole backup before replacing anything, then swaps all data in one transaction. */
  importBackup(json: string): Promise<SavedState>;
  close(): void;
}

function openDatabase(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("profile", { keyPath: "id" });
      db.createObjectStore("habits", { keyPath: "id" });
      db.createObjectStore("quests", { keyPath: "id" });
      db.createObjectStore("activeTimers", { keyPath: "questId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB."));
  });
}

const byKeys =
  <T>(...keys: ((item: T) => string)[]) =>
  (a: T, b: T): number => {
    for (const key of keys) {
      const [x, y] = [key(a), key(b)];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };

/** The canonical record order, shared with the in-memory state so a reload never reorders the screen. */
export function sortState(state: SavedState): SavedState {
  return {
    profile: state.profile,
    habits: [...state.habits].sort(byKeys((h) => h.createdAt, (h) => h.id)),
    quests: [...state.quests].sort(byKeys((q) => q.dayKey, (q) => q.lockedAt, (q) => q.id)),
    timers: [...state.timers].sort(byKeys((t) => t.startedAt, (t) => t.questId)),
  };
}

function writeAll(tx: IDBTransaction, changes: StoreChanges): void {
  const store = (name: StoreName) => tx.objectStore(name);
  if (changes.profile) store("profile").put(changes.profile);
  for (const habit of changes.habits ?? []) store("habits").put(habit);
  for (const quest of changes.quests ?? []) store("quests").put(quest);
  for (const timer of changes.timers ?? []) store("activeTimers").put(timer);
  for (const questId of changes.deleteTimerIds ?? []) store("activeTimers").delete(questId);
}

export function createStorage(dbName: string = DB_NAME): LifeLevelStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const getDb = () => {
    dbPromise ??= openDatabase(dbName).then((db) => {
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      return db;
    });
    return dbPromise;
  };

  /** Resolves with `work`'s result once the transaction commits; a throw inside `work` aborts it. */
  async function transact<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => T): Promise<T> {
    const tx = (await getDb()).transaction(STORES, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    });
    try {
      const result = work(tx);
      await done;
      return result;
    } catch (err) {
      done.catch(() => {});
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        try {
          tx.abort();
        } catch {
          // Already finished or aborted.
        }
      }
      throw err;
    }
  }

  async function load(): Promise<SavedState> {
    const requests = await transact("readonly", (tx) => ({
      profile: tx.objectStore("profile").get(PROFILE_ID) as IDBRequest<Profile | undefined>,
      habits: tx.objectStore("habits").getAll() as IDBRequest<Habit[]>,
      quests: tx.objectStore("quests").getAll() as IDBRequest<LockedQuest[]>,
      timers: tx.objectStore("activeTimers").getAll() as IDBRequest<ActiveTimer[]>,
    }));
    return sortState({
      profile: requests.profile.result ?? null,
      habits: requests.habits.result,
      quests: requests.quests.result,
      timers: requests.timers.result,
    });
  }

  return {
    load,

    commit: (changes) => transact("readwrite", (tx) => writeAll(tx, changes)),

    async exportBackup(now) {
      const state = await load();
      return {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        app: "LifeLevel",
        exportedAt: now.toISOString(),
        profile: state.profile,
        habits: state.habits,
        quests: state.quests,
        activeTimers: state.timers,
      };
    },

    async importBackup(json) {
      const backup = parseBackupJson(json);
      await transact("readwrite", (tx) => {
        for (const name of STORES) tx.objectStore(name).clear();
        writeAll(tx, {
          profile: backup.profile ?? undefined,
          habits: backup.habits,
          quests: backup.quests,
          timers: backup.activeTimers,
        });
      });
      return sortState({
        profile: backup.profile,
        habits: backup.habits,
        quests: backup.quests,
        timers: backup.activeTimers,
      });
    },

    close() {
      void dbPromise?.then((db) => db.close());
      dbPromise = null;
    },
  };
}

export const storage = createStorage();
