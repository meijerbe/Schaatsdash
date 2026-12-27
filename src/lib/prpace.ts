import { useEffect, useMemo, useState } from "react";
import { parseTime } from "./format";
import type { IsuResult, Src } from "./isu";
import { isDone, type Stage } from "./allround";

/** Race waarin een PR gereden is; `passages` is null als de ronden niet te vinden zijn. */
export interface PrRace { skaterId: number; time: number; date: string; city: string; altitude: number | null; passages: number[] | null }
export interface Pace {
  nr: number; pb: number; race: PrRace | null;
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

/** PR-races van alle deelnemers aan één afstand. */
export function usePrRaces(src: Src, stage: Stage | undefined) {
  const [state, setState] = useState<{ url: string; map: Map<number, PrRace>; failed: boolean } | null>(null);
  const dist = stage?.comp?.distance.identifier, cat = stage?.comp?.category;
  const ids = (stage?.results ?? []).flatMap((r) => (r.competitor.skater ? [`${r.competitor.skater.id}:${encodeURIComponent(r.competitor.skater.lastName.replace(/[,:]/g, " "))}`] : [])).sort().join(",");
  const url = dist && cat && ids ? `/api/pr?src=${src}&dist=${dist}&cat=${cat}&skaters=${ids}` : null;
  useEffect(() => {
    if (!url) return;
    const ac = new AbortController();
    fetch(url, { signal: ac.signal })
      .then((r) => (r.ok ? (r.json() as Promise<PrRace[]>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((l) => setState({ url, map: new Map(l.map((x) => [x.skaterId, x])), failed: false }),
        (e: Error) => { if (e.name !== "AbortError") setState({ url, map: new Map(), failed: true }); });
    return () => ac.abort();
  }, [url]);
  return state && state.url === url ? { races: state.map, loading: false, failed: state.failed } : { races: null, loading: !!url, failed: false };
}

export function buildPaces(stage: Stage, pbs: Map<number, number> | undefined, races: Map<number, PrRace> | null): Map<number, Pace> {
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
    let schedule: number[];
    if (real) schedule = race.passages!;
    else {
      // De eigen rit van vandaag telt niet mee, anders vergelijkt een rijder zich met zichzelf
      const near = pool.filter((x) => x.id !== id).sort((a, b) => Math.abs(a.p[n - 1] - pb) - Math.abs(b.p[n - 1] - pb)).slice(0, NEAR);
      if (near.length < 3) continue;
      schedule = Array.from({ length: n }, (_, i) => pb * median(near.map((x) => x.p[i] / x.p[n - 1])));
    }
    const p = passages(r);
    const diff = p.flatMap((t, i) => (t == null || i >= n ? [] : [{ lap: i + 1, d: +(t - schedule[i]).toFixed(2) }]));
    const done = isDone(r), at = diff.at(-1)?.lap ?? 0, t = at ? p[at - 1]! : 0;
    if (done && diff.length) diff[diff.length - 1].d = +(Math.floor(parseTime(r.time)! * 100 + 1e-6) / 100 - pb).toFixed(2);
    const left = done ? 0 : n - at;
    out.set(r.competitor.number, {
      nr: r.competitor.number, pb, race: same ? race : null, real, schedule, diff, done, left,
      needLap: at && left ? (pb - t) / left : null, planLap: at && left ? (schedule[n - 1] - schedule[at - 1]) / left : null,
      lastLap: at > 1 ? t - (p[at - 2] ?? NaN) : null,
      expected: at >= 2 && left ? pb * (t / schedule[at - 1]) : null,
    });
  }
  return out;
}

export function usePaces(src: Src, stage: Stage | undefined, pbs: Map<number, Map<number, number>>) {
  const { races, loading, failed } = usePrRaces(src, stage);
  const paces = useMemo(() => (stage ? buildPaces(stage, pbs.get(stage.nr), races) : new Map<number, Pace>()), [stage, pbs, races]);
  return { paces, loading, failed };
}
