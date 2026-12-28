import { parseTime } from "./format";
import type { RaceSnapshot, Standing } from "./schema";
import type { Passage } from "./db";

/**
 * ISU-resultaten (wereldbeker, EK, WK) via api.isuresults.eu en KNSB-langebaan (NK's, kwalificatie)
 * via live-api.schaatsen.nl. Beide draaien op hetzelfde platform (SCG) met hetzelfde datamodel.
 * Event-id's overlappen tussen de bronnen (2027_NED_0002 = EK bij de ISU, NK Sprint bij de KNSB),
 * dus de bron hoort altijd bij het id. Vastgesteld 27-12-2026:
 *   /events/                                  kalender (nieuwste eerst, gepagineerd)
 *   /events/{isuId}/competitions/             programma per evenement, met isLive per onderdeel
 *   /events/{isuId}/competitions/{n}/results/ uitslag met per ronde passageTime + rank
 *   /events/{isuId}/competitions/{n}/personal-bests/   PR's van de deelnemers (vóór de wedstrijd)
 *   /events/{isuId}/championships/            klassementen (allround/sprint) met hun afstanden
 * Tijdens een rit: time/status zijn null en laps groeit per doorkomst.
 */

export type Src = "isu" | "knsb";
export const SRC: Record<Src, { label: string; base: string; credit: string }> = {
  isu: { label: "ISU", base: "https://api.isuresults.eu", credit: "ISU-resultaten (api.isuresults.eu)" },
  knsb: { label: "KNSB", base: "https://live-api.schaatsen.nl", credit: "KNSB live uitslagen (liveresults.schaatsen.nl)" },
};

export interface IsuTrack { name: string; city: string; country: string; timeZone: string; isOutdoor: boolean; altitude?: number | null }
export interface IsuEvent {
  isuId: string; name: string; start: string; end: string; season: number;
  tags: string[]; track: IsuTrack; isCancelled: boolean; logo: string | null;
}
export interface IsuCompetition {
  scheduleNumber: number; type: "ID" | "MS" | "TS" | string; title: string; start: string;
  distance: { identifier: string; name: string; distance: number | null; lapCount: number };
  category: "M" | "F" | string; division: string; isLive: boolean; isOfficial: boolean; lastUpdate: string | null;
}
export interface IsuLap { number: number; time: string; passageTime: string; rank: number | null; sprintPoints?: number | null }
export interface IsuResult {
  id: number; type: "ms" | "ind" | string;
  competitor: { number: number; skater?: { id: number; firstName: string; lastName: string; country: string }; team?: { name: string; country: string } };
  rank: number | null; status: number | null; time: string | null; timeBehind: string | null;
  sprintPoints?: number | null; startNumber?: number; startLane?: string; laps: IsuLap[];
}

export interface IsuChampionship {
  id: number; name: string; identifier: string; order: number; type: "allround" | "sprint" | string; category: "M" | "F" | string;
  stages: { number: number; name: string; competition: string }[];
}

/** Via eigen proxy (Vercel); valt lokaal terug op rechtstreeks ophalen. */
export async function isuGet<T>(src: Src, path: string, signal?: AbortSignal): Promise<T> {
  const tryFetch = async (url: string) => {
    const r = await fetch(url, { signal, cache: "no-store" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  };
  try {
    return await tryFetch(`/api/isu?src=${src}&path=${encodeURIComponent(path)}`);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return tryFetch(SRC[src].base + path);
  }
}

export const listEvents = (src: Src, signal?: AbortSignal) =>
  isuGet<{ results: IsuEvent[] }>(src, "/events/", signal).then((r) => r.results);
export const listEventsPage = (src: Src, page: number) => isuGet<{ next: string | null; results: IsuEvent[] }>(src, `/events/?page=${page}`);
export const listCompetitions = (src: Src, eventId: string, signal?: AbortSignal) =>
  isuGet<IsuCompetition[]>(src, `/events/${eventId}/competitions/`, signal);
export const listChampionships = (src: Src, eventId: string, signal?: AbortSignal) =>
  isuGet<IsuChampionship[]>(src, `/events/${eventId}/championships/`, signal);
export const getResults = (src: Src, eventId: string, nr: number, signal?: AbortSignal) =>
  isuGet<IsuResult[]>(src, `/events/${eventId}/competitions/${nr}/results/`, signal);
/** PR's per skater-id, in seconden */
export const getPersonalBests = (src: Src, eventId: string, nr: number, signal?: AbortSignal) =>
  isuGet<{ skaterId: number; time: string | null }[]>(src, `/events/${eventId}/competitions/${nr}/personal-bests/`, signal)
    .then((l) => new Map(l.flatMap((x) => { const t = parseTime(x.time); return t == null ? [] : [[x.skaterId, t] as const]; })));

export interface PrBest { time: number; altitude: number | null }
/** Alle PR's van één rijder: afstand-id ("ID_1500") → seconden en hoogte van de baan */
export const getSkaterBests = (src: Src, skaterId: number, signal?: AbortSignal) =>
  isuGet<{ distance: string; time: string | null; track: { altitude: number | null } | null }[]>(src, `/skaters/${skaterId}/personal-best/`, signal).then((l) => {
    const m = new Map<string, PrBest>();
    for (const x of l) { const t = parseTime(x.time); if (t != null && t < (m.get(x.distance)?.time ?? Infinity)) m.set(x.distance, { time: t, altitude: x.track?.altitude ?? null }); }
    return m;
  });

export const skaterName = (r: IsuResult) =>
  r.competitor.skater ? `${r.competitor.skater.firstName} ${r.competitor.skater.lastName}` : r.competitor.team?.name ?? `#${r.competitor.number}`;
export const country = (r: IsuResult) => r.competitor.skater?.country ?? r.competitor.team?.country ?? null;

/**
 * Massastart → hetzelfde model als een marathon: stand + passages per ronde.
 * Land telt als "ploeg" (voor kopwerk per land). Uitgeschakelde rijders (status ≠ 0, minder ronden)
 * komen als ronde-achterstand in beeld.
 */
export function massStartToModel(ev: IsuEvent, comp: IsuCompetition, results: IsuResult[]) {
  const key = `isu|${ev.isuId}|${comp.scheduleNumber}`;
  const passages: Passage[] = [];
  const maxLaps = Math.max(0, ...results.map((r) => r.laps.length));
  const rows = results.map((r) => {
    const last = r.laps.at(-1);
    r.laps.forEach((l) =>
      passages.push({ raceKey: key, nr: r.competitor.number, lap: l.number, time: parseTime(l.passageTime), lapTime: parseTime(l.time), pos: l.rank ?? 0 }),
    );
    return { r, laps: r.laps.length, time: parseTime(last?.passageTime), lastLap: parseTime(last?.time) };
  });
  rows.sort((a, b) => b.laps - a.laps || (a.time ?? Infinity) - (b.time ?? Infinity));
  const leaderTime = rows[0]?.time ?? null;

  const standings: Standing[] = rows.map(({ r, laps, time, lastLap }, i) => ({
    pos: i + 1,
    nr: r.competitor.number,
    name: skaterName(r),
    laps,
    time,
    gap: i === 0 || laps < maxLaps || time == null || leaderTime == null ? null : +(time - leaderTime).toFixed(3),
    lapsDown: maxLaps - laps,
    diffAhead: null,
    lastLap,
    best: bestLap(r.laps),
    points: r.sprintPoints ?? (r.laps.reduce((s, l) => s + (l.sprintPoints ?? 0), 0) || null),
    finished: r.status === 0 && laps === comp.distance.lapCount,
  }));

  const lapTimes = results.flatMap((r) => r.laps.map((l) => parseTime(l.time) ?? 0)).filter((t) => t > 15);
  const fastest = results
    .flatMap((r) => r.laps.map((l) => ({ t: parseTime(l.time) ?? Infinity, nr: r.competitor.number, lap: l.number })))
    .filter((x) => x.t > 15)
    .sort((a, b) => a.t - b.t)[0];

  const snapshot: RaceSnapshot = {
    capturedAt: comp.lastUpdate ?? new Date().toISOString(),
    source: "live",
    race: {
      track: ev.track.city,
      title: `${comp.title}`,
      subtitle: `${ev.name} · ${ev.track.city} (${ev.track.country}) · ${new Date(comp.start).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`,
      lapsTotal: comp.distance.lapCount,
      lapsToGo: Math.max(0, comp.distance.lapCount - maxLaps),
      duration: leaderTime,
      lapLength: 400,
    },
    standings,
    riders: results.map((r) => ({ nr: r.competitor.number, name: skaterName(r), sponsor: country(r) })),
    stats: {
      avgLap: lapTimes.length ? lapTimes.reduce((a, b) => a + b, 0) / lapTimes.length : null,
      fastestLap: fastest ? { time: fastest.t, nr: fastest.nr, lap: fastest.lap } : null,
      started: results.length,
      active: results.filter((r) => r.status === 0).length,
    },
  };
  return { snapshot, passages };
}

function bestLap(laps: IsuLap[]): number | null {
  const t = laps.map((l) => parseTime(l.time) ?? Infinity).filter((x) => x > 15 && x < 120);
  return t.length ? Math.min(...t) : null;
}

/** Datum "2027-01-29" → "29 jan" */
export const shortDate = (d: string) => new Date(d).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });

export const TAG_LABEL: Record<string, string> = {
  "world-cup": "Wereldbeker", world: "WK", european: "EK", olympic: "Olympische Spelen",
  "four-continents": "4CK", national: "NK / nationaal", "all-round": "Allround", sprint: "Sprint", single: "Afstanden", junior: "Junioren", senior: "Senioren",
};
