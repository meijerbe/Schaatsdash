import { toSnapshot, type Collections } from "./livemarathon";
import { raceKey, type RaceSnapshot } from "./schema";
import type { Passage } from "./db";

/**
 * Opgenomen wedstrijden uit Supabase (schema `schaatsdash`), via de publieke Edge Function sd-read.
 * De opname draait server-side (sd-recorder, elke minuut via pg_cron), ook als niemand kijkt.
 */
export const SD_READ_URL =
  import.meta.env.VITE_SD_READ_URL || "https://lwplxkuobfwjnqhnpyne.supabase.co/functions/v1/sd-read";

type Doc = Record<string, unknown> & { _id: string };
interface ReadResponse {
  race: { race_key: string; track: string; starts_at: string };
  riders: { nr: number; name: string | null; sponsor: string | null; relatienummer: string | null }[];
  passages: { nr: number; lap: number; time_s: number | null; lap_s: number | null; pos: number | null }[];
  standing: { leader_lap: number; captured_at: string; data: { tracks: Doc | null; races: Doc | null; stand: Doc[] } } | null;
}

export interface ServerRace {
  snapshot: RaceSnapshot;
  passages: Passage[];
  startsAt: string;
}

export async function fetchServerRace(track: string, signal?: AbortSignal): Promise<ServerRace | null> {
  const r = await fetch(`${SD_READ_URL}?track=${encodeURIComponent(track)}`, { signal, cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = (await r.json()) as ReadResponse;
  if (!body.standing) return null;

  // Ruwe Meteor-documenten terug in collecties zetten en dezelfde omzetting gebruiken als live
  const { tracks, races, stand } = body.standing.data;
  const cols: Collections = new Map([
    ["tracks", new Map(tracks ? [[track, { ...tracks, _id: track }]] : [])],
    ["races", new Map(races ? [[track, { ...races, _id: track }]] : [])],
    ["stand", new Map(stand.map((d) => [d._id, d]))],
  ]);
  const snap = toSnapshot(cols, track);
  if (!snap) return null;
  const snapshot: RaceSnapshot = { ...snap, capturedAt: body.standing.captured_at };
  const key = raceKey(snapshot.race);
  // De opname gaf nummers met een letter een vervangend nummer vanaf 9000: koppel die op naam
  const byName = new Map(snapshot.standings.map((s) => [s.name, s.nr]));
  const known = new Map(body.riders.map((r) => [r.nr, (r.nr >= 9000 && byName.get(r.name ?? "")) || r.nr]));
  const passages: Passage[] = body.passages.map((p) => ({
    raceKey: key, nr: known.get(p.nr) ?? p.nr, lap: p.lap, time: p.time_s, lapTime: p.lap_s, pos: p.pos ?? 0,
  }));
  return { snapshot, passages, startsAt: body.race.starts_at };
}

/** Opgenomen wedstrijden als banenlijst: reserve voor de kalender als de KNSB-bron niet reageert. */
export async function fetchRecordedTracks() {
  const r = await fetch(`${SD_READ_URL}?list=1`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const rows = (await r.json()) as { track: string; title: string | null; category: string | null; starts_at: string; laps_total: number | null; laps_recorded: number | null }[];
  const seen = new Set<string>();
  return rows.filter((x) => !seen.has(x.track) && seen.add(x.track)).map((x) => ({
    id: x.track, name: x.title, category: x.category, date: new Date(x.starts_at).toISOString(),
    // De bron telt na de finish soms één ronde bij het totaal op
    done: x.laps_total != null && x.laps_total > 5 && (x.laps_recorded ?? 0) >= x.laps_total - 1,
  }));
}
