import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import type { NewHabitInput } from "../game";
import { createStorage, type LifeLevelStore } from "../storage/store";
import { createSession } from "./session";

const squats: NewHabitInput = { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true };
const focus: NewHabitInput = { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false };

let dbCounter = 0;
const stores: LifeLevelStore[] = [];

afterEach(() => {
  while (stores.length > 0) stores.pop()?.close();
});

function setup(start: Date) {
  dbCounter += 1;
  const store = createStorage(`lifelevel-session-${dbCounter}`);
  stores.push(store);
  let now = start;
  const session = createSession(store, () => now);
  return {
    store,
    session,
    setNow: (next: Date) => {
      now = next;
    },
  };
}

describe("session", () => {
  it("awakens, persists, and reloads the same state from storage", async () => {
    const { store, session } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    expect(session.getState().status).toBe("ready");

    await session.awaken("Kael", [squats, focus]);
    const state = session.getState();
    expect(state.profile?.name).toBe("Kael");
    expect(state.habits).toHaveLength(2);
    expect(state.quests.map((q) => q.habitName).sort()).toEqual(["Deep work", "Squats"]);
    expect(state.notices[0]?.message).toMatch(/2 daily quests locked/);

    const reloaded = createSession(store, () => new Date(2026, 11, 3, 10));
    await reloaded.load();
    expect(reloaded.getState()).toMatchObject({
      profile: state.profile,
      habits: state.habits,
      quests: state.quests,
    });
  });

  it("rolls the day over on refresh and locks the new day's quests", async () => {
    const { session, setNow } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    await session.awaken("Kael", [squats]);

    setNow(new Date(2026, 11, 4, 4, 0, 1));
    await session.refresh();

    const { dayKey, quests } = session.getState();
    expect(dayKey).toBe("2026-12-04");
    expect(quests.map((q) => [q.dayKey, q.status])).toEqual([
      ["2026-12-03", "missed"],
      ["2026-12-04", "open"],
    ]);
  });

  it("keeps a stopped timer when the report cannot be recorded", async () => {
    const { store, session, setNow } = setup(new Date(2026, 11, 3, 23, 30));
    await session.load();
    await session.awaken("Kael", [focus]);
    const questId = session.getState().quests[0]!.id;
    await session.startTimer(questId);

    // Dawn passes while the timer runs, so the quest can no longer be reported.
    setNow(new Date(2026, 11, 4, 4, 10));
    await expect(session.stopTimer(questId)).rejects.toThrow(/past quest/);

    expect(session.getState().timers.map((t) => t.questId)).toEqual([questId]);
    expect((await store.load()).timers.map((t) => t.questId)).toEqual([questId]);
  });

  it("records a stopped timer and removes it in the same commit", async () => {
    const { store, session, setNow } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    await session.awaken("Kael", [focus]);
    const questId = session.getState().quests[0]!.id;
    await session.startTimer(questId);

    setNow(new Date(2026, 11, 3, 9, 10, 30));
    const result = await session.stopTimer(questId);
    expect(result).toMatchObject({ expDelta: expect.any(Number), quest: { id: questId } });

    const saved = await store.load();
    expect(saved.timers).toEqual([]);
    expect(saved.quests[0]).toMatchObject({ status: "partial", reportedAmount: 10, proofSource: "timer" });
    expect(session.getState().quests[0]).toEqual(saved.quests[0]);
  });

  it("leaves state untouched when an action fails", async () => {
    const { session } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    await session.awaken("Kael", [squats]);
    const before = session.getState();

    await expect(session.report(before.quests[0]!.id, { amount: 0, source: "honor" })).rejects.toThrow();
    expect(session.getState()).toBe(before);
  });

  it("reloads from storage, so Retry recovers data written elsewhere", async () => {
    const { store, session } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    expect(session.getState().profile).toBeNull();

    const other = createSession(store, () => new Date(2026, 11, 3, 9));
    await other.load();
    await other.awaken("Kael", [squats]);

    await session.load();
    expect(session.getState().profile?.name).toBe("Kael");
  });

  it("reports load failures as an error state", async () => {
    const failing = {
      load: () => Promise.reject(new Error("IndexedDB unavailable")),
    } as unknown as LifeLevelStore;
    const session = createSession(failing);
    await session.load();
    expect(session.getState()).toMatchObject({ status: "error", error: "IndexedDB unavailable" });
  });

  it("round-trips an exported backup through import", async () => {
    const { session } = setup(new Date(2026, 11, 3, 9));
    await session.load();
    await session.awaken("Kael", [squats]);
    await session.report(session.getState().quests[0]!.id, { amount: 20, source: "honor" });
    const { json, filename } = await session.exportBackup();
    expect(filename).toBe("lifelevel-backup-2026-12-03.json");

    const { session: fresh } = setup(new Date(2026, 11, 3, 10));
    await fresh.load();
    await fresh.importBackup(json);
    expect(fresh.getState().profile).toEqual(session.getState().profile);
    expect(fresh.getState().quests).toEqual(session.getState().quests);
    expect(fresh.getState().notices[0]?.message).toMatch(/Backup restored for Kael/);
  });
});
