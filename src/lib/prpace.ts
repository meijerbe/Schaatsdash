import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useStored } from "./hooks";
import { parseTime } from "./format";
import type { IsuResult, Src } from "./isu";
import { isDone, type Stage } from "./allround";

/** Race waarin een PR gereden is; `passages` is null als de ronden niet te vinden zijn. */
export interface PrRace { skaterId: number; time: number; date: string; city: string; altitude: number | null; passages: number[] | null }
export interface Pace {
  nr: number; pb: number; race: PrRace | null;
  /** richttijd: het PR, of het PR omgerekend naar de hoogte van deze baan */ target: number;
  /** hoogtefactor (> 1 = PR hoger gereden dan hier); null = baan van het PR onbekend */ factor: number | null;
  /** laatste verschil met het PR en met het omgerekende PR, los van de gekozen weergave */ dReal: number | null; dAdj: number | null;
  /** doorkomsten van vandaag */ passages: (number | null)[];
  /** aandeel van de eindtijd per doorkomst bij vergelijkbare rijders */ peer: number[] | null;
  /** true = echte ronden van de PR-race, false = geschat uit vergelijkbare rijders */ real: boolean;
  /** schema: tijd bij elke doorkomst (index 0 = doorkomst 1) */ schedule: number[];
  /** verschil met het schema bij elke gereden doorkomst; min = sneller dan PR */ diff: { lap: number; d: number }[];
  done: boolean;
  /** onderweg: gemiddelde ronde die nog nodig is voor een PR, en de ronden uit het schema */
  left: number; needLap: number | null; planLap: number | null; lastLap: number | null;
  /** eindtijd als hij dezelfde verhouding tot het schema houdt */ expected: number | null;
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const NEAR = 7;
/** Senioren rijden gemiddeld 2,1 % sneller per 1000 m hoogte (VU, Race factors affecting performance times in elite long-track speed skating) */
const PER_KM = 0.021;
/** Hoogte (m) van de baan waar nu gereden wordt */
export const RinkAltitude = createContext<number | null>(null);

/** Meerdere kaarten vragen dezelfde afstand op: één keer ophalen */
const inflight = new Map<string, Promise<PrRace[]>>();
function fetchRaces(url: string) {
  let p = inflight.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? (r.json() as Promise<PrRace[]>) : Promise.reject(new Error(`HTTP ${r.status}`))));
    inflight.set(url, p);
    p.catch(() => inflight.delete(url));
  }
  return p;
}
/** PR-races van alle deelnemers aan één afstand. */
export function usePrRaces(src: Src, stage: Stage | undefined) {
  const [state, setState] = useState<{ url: string; map: Map<number, PrRace>; failed: boolean } | null>(null);
  const dist = stage?.comp?.distance.identifier, cat = stage?.comp?.category;
  const ids = (stage?.results ?? []).flatMap((r) => (r.competitor.skater ? [`${r.competitor.skater.id}:${encodeURIComponent(r.competitor.skater.lastName.replace(/[,:]/g, " "))}`] : [])).sort().join(",");
  const url = dist && cat && ids ? `/api/pr?src=${src}&dist=${dist}&cat=${cat}&skaters=${ids}` : null;
  useEffect(() => {
    if (!url) return;
    let on = true;
    fetchRaces(url).then((l) => { if (on) setState({ url, map: new Map(l.map((x) => [x.skaterId, x])), failed: false }); },
      () => { if (on) setState({ url, map: new Map(), failed: true }); });
    return () => { on = false; };
  }, [url]);
  return state && state.url === url ? { races: state.map, loading: false, failed: state.failed } : { races: null, loading: !!url, failed: false };
}

export function buildPaces(stage: Stage, pbs: Map<number, number> | undefined, races: Map<number, PrRace> | null, altitude: number | null, adj: boolean): Map<number, Pace> {
  const out = new Map<number, Pace>();
  const n = stage.comp?.distance.lapCount ?? 0;
  if (n < 2 || !pbs) return out;
  const passages = (r: IsuResult) => r.laps.map((l) => parseTime(l.passageTime));
  // Voorbeelden om een schema uit af te leiden: gevonden PR-races en de ritten van vandaag
  const pool = [
    ...[...(races?.values() ?? [])].flatMap((x) => (x.passages?.length === n ? [{ id: x.skaterId, p: x.passages }] : [])),
    ...stage.results.filter(isDone).flatMap((r) => { const p = passages(r); return p.length === n && p.every((x) => x != null) ? [{ id: r.competitor.skater?.id ?? 0, p: p as number[] }] : []; }),
  ];
  for (const r of stage.results) {
    const id = r.competitor.skater?.id;
    const pb = id != null ? pbs.get(id) : undefined;
    if (id == null || pb == null) continue;
    const race = races?.get(id) ?? null;
    // Het profiel kan al een PR van vandaag tonen; alleen bruikbaar als het om het PR van vóór deze rit gaat
    const same = race != null && Math.abs(race.time - pb) < 0.015;
    const real = same && race.passages?.length === n;
    const factor = same && race.altitude != null && altitude != null ? 1 + (PER_KM * (race.altitude - altitude)) / 1000 : null;
    const f = adj ? factor ?? 1 : 1, target = pb * f;
    // De eigen rit van vandaag telt niet mee, anders vergelijkt een rijder zich met zichzelf
    const near = pool.filter((x) => x.id !== id).sort((a, b) => Math.abs(a.p[n - 1] - pb) - Math.abs(b.p[n - 1] - pb)).slice(0, NEAR);
    const peer = near.length < 3 ? null : Array.from({ length: n }, (_, i) => median(near.map((x) => x.p[i] / x.p[n - 1])));
    if (!real && !peer) continue;
    const base = real ? race.passages! : peer!.map((s) => pb * s);
    const schedule = base.map((x) => x * f);
    const p = passages(r);
    const diff = p.flatMap((t, i) => (t == null || i >= n ? [] : [{ lap: i + 1, d: +(t - schedule[i]).toFixed(2) }]));
    const done = isDone(r), at = diff.at(-1)?.lap ?? 0, t = at ? p[at - 1]! : 0;
    const end = done ? Math.floor(parseTime(r.time)! * 100 + 1e-6) / 100 : null;
    if (end != null && diff.length) diff[diff.length - 1].d = +(end - target).toFixed(2);
    const off = (k: number) => (end != null ? +(end - pb * k).toFixed(2) : at ? +(t - base[at - 1] * k).toFixed(2) : null);
    const left = done ? 0 : n - at;
    out.set(r.competitor.number, {
      nr: r.competitor.number, pb, race: same ? race : null, target, factor, dReal: off(1), dAdj: factor != null ? off(factor) : null, passages: p, peer, real, schedule, diff, done, left,
      needLap: at && left ? (target - t) / left : null, planLap: at && left ? (schedule[n - 1] - schedule[at - 1]) / left : null,
      lastLap: at > 1 ? t - (p[at - 2] ?? NaN) : null,
      expected: at >= 2 && left ? target * (t / schedule[at - 1]) : null,
    });
  }
  return out;
}

export function usePaces(src: Src, stage: Stage | undefined, pbs: Map<number, Map<number, number>>) {
  const { races, loading, failed } = usePrRaces(src, stage);
  const altitude = useContext(RinkAltitude);
  const [adj, setAdj] = useStored("sd-pr-hoogte", false);
  const paces = useMemo(() => (stage ? buildPaces(stage, pbs.get(stage.nr), races, altitude, adj) : new Map<number, Pace>()), [stage, pbs, races, altitude, adj]);
  return { paces, loading, failed, adj, setAdj };
}
