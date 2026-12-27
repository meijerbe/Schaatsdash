import { parseTime } from "./format";
import type { IsuChampionship, IsuCompetition, IsuResult } from "./isu";
import { country, skaterName } from "./isu";

/**
 * Klassement over vier afstanden (allround of sprint).
 * Punten = tijd per 500 m, afgekapt op 3 decimalen; tijden tellen op honderdsten (ISU-regel).
 *
 * Het officiële klassement zet tijdens een afstand iedereen die al gereden heeft vóór de rest.
 * Hier staat daarom apart: het klassement van wie de afstand af heeft, en voor de rest de tijd
 * die nodig is om de koppositie te pakken.
 */

export interface Stage { number: number; name: string; comp: IsuCompetition | null; nr: number; factor: number; results: IsuResult[] }
export interface Row {
  nr: number; skaterId: number | null; name: string; country: string | null;
  times: (number | null)[]; points: (number | null)[]; ranks: (number | null)[];
  /** aantal opeenvolgend voltooide afstanden */ done: number;
  total: number; out: boolean;
}
export interface Ranked extends Row { pos: number; /** achterstand in seconden op de referentieafstand */ gapSec: number }
export interface ToRide extends Row {
  pair: number | null; lane: string | null; pb: number | null;
  /** tijd (s) die nodig is voor de leiding, resp. plek 3, in het virtuele klassement */
  needLead: number | null; needPodium: number | null;
  /** onderweg: laatste doorkomst en virtueel verschil met de klassementsleider op dat punt */
  lap: number; passage: number | null; virtual: number | null;
  /** hetzelfde verschil bij elke doorkomst tot nu toe */ virtualLaps: { lap: number; d: number }[];
}
export interface Projection { row: Row; total: number; complete: boolean }

const trunc = (x: number, d: number) => Math.floor(x * 10 ** d + 1e-6) / 10 ** d;
export const pointsOf = (sec: number, factor: number) => trunc(trunc(sec, 2) / factor, 3);
const add = (a: number, b: number) => Math.round((a + b) * 1000) / 1000;

export function stageNr(url: string): number {
  return Number(url.match(/competitions\/(\d+)/)?.[1] ?? 0);
}

export function buildStages(ch: IsuChampionship, comps: IsuCompetition[], results: Map<number, IsuResult[]>): Stage[] {
  // Bij een ISU-sprint heten beide 500 m's hetzelfde: nummer ze dan zelf
  const nameOf = (i: number) => {
    const same = ch.stages.flatMap((s, j) => (s.name === ch.stages[i].name ? [j] : []));
    return same.length > 1 ? `${same.indexOf(i) + 1}e ${ch.stages[i].name}` : ch.stages[i].name;
  };
  return ch.stages.map((s, i) => {
    const nr = stageNr(s.competition);
    const comp = comps.find((c) => c.scheduleNumber === nr) ?? null;
    return { number: s.number, name: nameOf(i), comp, nr, factor: (comp?.distance.distance ?? 500) / 500, results: results.get(nr) ?? [] };
  });
}

export const isDone = (r: IsuResult) => r.status === 0 && r.time != null;
/** niet gestart, gevallen of gediskwalificeerd */
const isOut = (r: IsuResult) => r.status != null && r.status !== 0;
export const isRiding = (r: IsuResult, lapCount: number) => r.status == null && r.time == null && r.laps.length > 0 && r.laps.length < lapCount;

export function buildAllround(stages: Stage[], pbs: Map<number, Map<number, number>>) {
  const rows = new Map<number, Row>();
  for (const [i, st] of stages.entries()) {
    for (const r of st.results) {
      const nr = r.competitor.number;
      const row = rows.get(nr) ?? {
        nr, skaterId: r.competitor.skater?.id ?? null, name: skaterName(r), country: country(r),
        times: stages.map(() => null), points: stages.map(() => null), ranks: stages.map(() => null), done: 0, total: 0, out: false,
      };
      rows.set(nr, row);
      if (isDone(r)) {
        const t = parseTime(r.time)!;
        row.times[i] = t;
        row.points[i] = pointsOf(t, st.factor);
        row.ranks[i] = r.rank;
      }
      if (isOut(r)) row.out = true;
    }
  }
  for (const row of rows.values()) {
    row.done = row.points.findIndex((p) => p == null);
    if (row.done < 0) row.done = stages.length;
    row.total = row.points.slice(0, row.done).reduce<number>((s, p) => add(s, p!), 0);
  }
  const all = [...rows.values()];

  // Huidige afstand: de eerste waarvan nog niet alle deelnemers klaar zijn
  let k = stages.findIndex((s) =>
    !s.results.length || (!(s.comp?.isOfficial && !s.comp.isLive) && s.results.some((r) => !isDone(r) && !isOut(r))));
  const finished = k < 0;
  if (finished) k = stages.length - 1;

  const standingsAfter = (n: number, refFactor: number): Ranked[] => {
    const list = all.filter((r) => r.done >= n && !(r.out && r.done < n))
      .map((r) => ({ r, t: r.points.slice(0, n).reduce<number>((s, p) => add(s, p!), 0) }))
      .sort((a, b) => a.t - b.t);
    return list.map(({ r, t }, i) => ({ ...r, total: t, pos: i + 1, gapSec: (t - list[0].t) * refFactor }));
  };

  const cur = stages[k];
  const riddenNow = all.some((r) => r.done > k);
  // Loopt de afstand al, dan het klassement t/m deze afstand; anders t/m de vorige
  const upTo = finished ? stages.length : riddenNow ? k + 1 : k;
  const next = stages[Math.min(upTo, stages.length - 1)];
  const ranking = standingsAfter(upTo, finished ? cur.factor : riddenNow ? cur.factor : next.factor);
  const target = finished ? [] : standingsAfter(k + 1, cur.factor);

  const lead = target[0] ?? null;
  const third = target[2] ?? null;
  const leadRes = lead ? cur.results.find((r) => r.competitor.number === lead.nr) : null;
  const leadPrev = lead ? prevTotal(lead, k) : 0;

  const toRide: ToRide[] = finished ? [] : (cur.results.length
    ? cur.results.filter((r) => !isDone(r) && !isOut(r)).map((r) => ({ row: rows.get(r.competitor.number)!, r }))
    : all.filter((r) => r.done === k && !r.out).map((row) => ({ row, r: null as IsuResult | null })))
    .map(({ row, r }) => {
      const prev = prevTotal(row, k);
      const need = (t: Ranked | null) => (t ? trunc((t.total - prev) * cur.factor, 2) : null);
      const last = r?.laps.at(-1);
      const passage = parseTime(last?.passageTime);
      const ref = last ? parseTime(leadRes?.laps.find((l) => l.number === last.number)?.passageTime) : null;
      return {
        ...row, pair: r?.startNumber ?? null, lane: r?.startLane ?? null,
        pb: row.skaterId != null ? pbs.get(cur.nr)?.get(row.skaterId) ?? null : null,
        needLead: row.done >= k ? need(lead) : null, needPodium: row.done >= k ? need(third) : null,
        lap: last?.number ?? 0, passage,
        virtualLaps: row.done < k ? [] : (r?.laps ?? []).flatMap((l) => {
          const a = parseTime(l.passageTime), b = parseTime(leadRes?.laps.find((x) => x.number === l.number)?.passageTime);
          return a == null || b == null ? [] : [{ lap: l.number, d: +(a - b - (leadPrev - prev) * cur.factor).toFixed(2) }];
        }),
        virtual: passage != null && ref != null && row.done >= k ? passage - ref - (leadPrev - prev) * cur.factor : null,
      };
    })
    .sort((a, b) => (a.pair ?? 999) - (b.pair ?? 999) || a.total - b.total);

  // Prognose: behaalde punten + PR op elke resterende afstand
  const projection: Projection[] = finished ? [] : all.filter((r) => !r.out && r.done >= Math.min(k, 1)).flatMap((row) => {
    let total = row.total;
    for (let i = row.done; i < stages.length; i++) {
      const pb = row.skaterId != null ? pbs.get(stages[i].nr)?.get(row.skaterId) : undefined;
      if (pb == null) return [];
      total = add(total, pointsOf(pb, stages[i].factor));
    }
    return [{ row, total, complete: row.done === stages.length }];
  }).sort((a, b) => a.total - b.total);

  // Wie (nog) niet in het klassement staat: uitgevallen of niet geplaatst voor de slotafstand
  const ranked = new Set([...ranking, ...toRide].map((r) => r.nr));
  const rest = all.filter((r) => !ranked.has(r.nr)).sort((a, b) => b.done - a.done || a.total - b.total);

  return { rows: all, rest, k, cur, finished, riddenNow, ranking, upTo, refStage: finished || riddenNow ? cur : next, lead, third, toRide, projection };
}

function prevTotal(row: Row, k: number) {
  return row.points.slice(0, k).reduce<number>((s, p) => add(s, p ?? 0), 0);
}
