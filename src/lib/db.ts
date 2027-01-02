import Dexie, { type EntityTable } from "dexie";
import { raceKey, type RaceSnapshot } from "./schema";
import { snapshotFingerprint } from "./derive";

export interface StoredSnapshot {
  id?: number;
  raceKey: string;
  track: string;
  capturedAt: string;
  fingerprint: string;
  data: RaceSnapshot;
}

/** Lokale opslag (IndexedDB) zodat de rondehistorie een refresh overleeft. */
export interface Passage {
  raceKey: string;
  nr: number;
  lap: number;
  /** Totale tijd bij passage (s) */
  time: number | null;
  lapTime: number | null;
  pos: number;
}

export const db = new Dexie("schaatsdash") as Dexie & {
  snapshots: EntityTable<StoredSnapshot, "id">;
  passages: EntityTable<Passage, "raceKey">;
};

db.version(1).stores({
  snapshots: "++id, raceKey, track, capturedAt, [raceKey+fingerprint]",
});
db.version(2).stores({
  snapshots: "++id, raceKey, track, capturedAt, [raceKey+fingerprint]",
  passages: "[raceKey+nr+lap], raceKey",
});

// Eenmalig: onder het NK voor de mannen stond lokaal nog de eindstand van de vrouwen. De opname vult alles aan.
db.version(3).stores({}).upgrade(async (tx) => {
  const key = "Heerenveen | Heerenveen - NK Marathon 2027 | Mannen Senioren - NK Marathon - 2-1-2027";
  await tx.table("snapshots").where({ raceKey: key }).delete();
  await tx.table("passages").where("raceKey").equals(key).delete();
});

/**
 * Live-opslag: per rijder per ronde één passage, en per kopronde één (steeds bijgewerkte) stand.
 * Houdt de opslag klein (±100 standen per wedstrijd) terwijl elke passage bewaard blijft.
 */
export async function saveLive(s: RaceSnapshot) {
  const key = raceKey(s.race);
  const fingerprint = `L${s.standings[0]?.laps ?? 0}`;
  await db.transaction("rw", db.snapshots, db.passages, async () => {
    await db.passages.bulkPut(
      s.standings.map((r) => ({ raceKey: key, nr: r.nr, lap: r.laps, time: r.time, lapTime: r.lastLap, pos: r.pos })),
    );
    const existing = await db.snapshots.where({ raceKey: key, fingerprint }).first();
    const row = { raceKey: key, track: s.race.track, capturedAt: s.capturedAt, fingerprint, data: s };
    if (existing) await db.snapshots.update(existing.id!, row);
    else await db.snapshots.add(row);
  });
}

/** Slaat een snapshot op tenzij exact dezelfde stand al bewaard is. */
export async function saveSnapshot(s: RaceSnapshot): Promise<boolean> {
  const key = raceKey(s.race);
  const fingerprint = snapshotFingerprint(s);
  const exists = await db.snapshots.where({ raceKey: key, fingerprint }).first();
  if (exists) return false;
  await db.snapshots.add({ raceKey: key, track: s.race.track, capturedAt: s.capturedAt, fingerprint, data: s });
  return true;
}

export async function clearRace(key: string) {
  await db.snapshots.where({ raceKey: key }).delete();
  await db.passages.where({ raceKey: key }).delete();
}
