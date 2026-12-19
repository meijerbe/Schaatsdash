import { RaceSnapshotSchema, type RaceSnapshot } from "./schema";

/** Banen zoals ze in het menu van livemarathon.schaatsen.nl staan. */
export const TRACKS = [
  "Alkmaar", "Amsterdam", "Breda", "Den Haag", "Deventer", "Enschede", "Geleen", "Groningen",
  "Haaksbergen", "Haarlem", "Hallum", "Heerenveen", "Hoorn", "Leeuwarden", "Lulea", "Nijelamer",
  "Nijeveen", "Nijmegen", "Rijssen", "Staphorst", "Tilburg", "Utrecht", "Weissensee", "Winterswijk",
];

export const sourceUrl = (track: string) =>
  `https://livemarathon.schaatsen.nl/baan/${encodeURIComponent(track)}`;

/** Fallback: haalt de stand op via de eigen API-route (Vercel Function). */
export async function fetchLive(track: string, signal?: AbortSignal): Promise<RaceSnapshot> {
  const res = await fetch(`/api/race?baan=${encodeURIComponent(track)}`, { signal, cache: "no-store" });
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) throw new Error("geen API-route beschikbaar (statische preview)");
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return RaceSnapshotSchema.parse(body);
}
