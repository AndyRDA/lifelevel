export const DEFAULT_DB_NAME = "lifelevel-db";
export const DB_VERSION = 1;

export const STORE_NAMES = {
  profile: "profile",
  habits: "habits",
  quests: "quests",
  activeTimers: "activeTimers",
} as const;

export type StoreName = (typeof STORE_NAMES)[keyof typeof STORE_NAMES];

export const ALL_STORE_NAMES: readonly StoreName[] = [
  STORE_NAMES.profile,
  STORE_NAMES.habits,
  STORE_NAMES.quests,
  STORE_NAMES.activeTimers,
] as const;

export const INDEX_NAMES = {
  habitsByStatus: "byStatus",
  questsByDayKey: "byDayKey",
  questsByHabitId: "byHabitId",
  activeTimersByDayKey: "byDayKey",
} as const;

export function openDatabase(
  dbName: string,
  version: number = DB_VERSION,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this environment."));
      return;
    }

    const request = globalThis.indexedDB.open(dbName, version);

    request.onupgradeneeded = () => {
      const db = request.result;
      const upgradeTx = request.transaction;

      if (!db.objectStoreNames.contains(STORE_NAMES.profile)) {
        db.createObjectStore(STORE_NAMES.profile, { keyPath: "id" });
      }

      const habitsStore = db.objectStoreNames.contains(STORE_NAMES.habits)
        ? upgradeTx?.objectStore(STORE_NAMES.habits)
        : db.createObjectStore(STORE_NAMES.habits, { keyPath: "id" });
      if (
        habitsStore &&
        !habitsStore.indexNames.contains(INDEX_NAMES.habitsByStatus)
      ) {
        habitsStore.createIndex(INDEX_NAMES.habitsByStatus, "status", {
          unique: false,
        });
      }

      const questsStore = db.objectStoreNames.contains(STORE_NAMES.quests)
        ? upgradeTx?.objectStore(STORE_NAMES.quests)
        : db.createObjectStore(STORE_NAMES.quests, { keyPath: "id" });
      if (questsStore) {
        if (!questsStore.indexNames.contains(INDEX_NAMES.questsByDayKey)) {
          questsStore.createIndex(INDEX_NAMES.questsByDayKey, "dayKey", {
            unique: false,
          });
        }
        if (!questsStore.indexNames.contains(INDEX_NAMES.questsByHabitId)) {
          questsStore.createIndex(INDEX_NAMES.questsByHabitId, "habitId", {
            unique: false,
          });
        }
      }

      const timersStore = db.objectStoreNames.contains(STORE_NAMES.activeTimers)
        ? upgradeTx?.objectStore(STORE_NAMES.activeTimers)
        : db.createObjectStore(STORE_NAMES.activeTimers, {
            keyPath: "questId",
          });
      if (
        timersStore &&
        !timersStore.indexNames.contains(INDEX_NAMES.activeTimersByDayKey)
      ) {
        timersStore.createIndex(INDEX_NAMES.activeTimersByDayKey, "dayKey", {
          unique: false,
        });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(
        request.error ??
          new Error(`Failed to open IndexedDB database "${dbName}".`),
      );
    };

    request.onblocked = () => {
      reject(
        new Error(
          `Opening IndexedDB database "${dbName}" was blocked by another open connection.`,
        ),
      );
    };
  });
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () =>
      reject(tx.error ?? new Error("IndexedDB transaction was aborted."));
  });
}

export async function runReadTransaction<T>(
  db: IDBDatabase,
  storeNames: StoreName | readonly StoreName[],
  operation: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(storeNames as string | string[], "readonly");
  const done = transactionDone(tx);

  let resultPromise: Promise<T>;
  try {
    resultPromise = operation(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Transaction may already be finished.
    }
    done.catch(() => {});
    throw err;
  }

  const [result] = await Promise.all([resultPromise, done]);
  return result;
}

export async function runWriteTransaction(
  db: IDBDatabase,
  storeNames: StoreName | readonly StoreName[],
  operation: (tx: IDBTransaction) => void,
): Promise<void> {
  const tx = db.transaction(storeNames as string | string[], "readwrite");
  const done = transactionDone(tx);

  try {
    operation(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Transaction may already be finished.
    }
    done.catch(() => {});
    throw err;
  }

  await done;
}
