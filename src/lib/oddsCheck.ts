import { buildStages, stageNr } from "./allround";
import { getPersonalBests, getResults, getSkaterBests, listChampionships, listCompetitions, listEventsPage, type IsuEvent, type IsuResult, type PrBest, type Src } from "./isu";
import { buildOddsInput, checkpoints, finalOrder, logLik, odds, type Checkpoint, type OddsInput, type OddsParams } from "./odds";

export interface Case { id: string; label: string; start: string; x: OddsInput; order: number[] }

/** Hooguit `n` aanvragen tegelijk */
function pool(n: number) {
  let busy = 0; const wait: (() => void)[] = [];
  return async <T>(f: () => Promise<T>): Promise<T> => {
    if (busy >= n) await new Promise<void>((r) => wait.push(r));
    busy++;
    try { return await f(); } finally { busy--; wait.shift()?.(); }
  };
}

/** Alle afgeronde allround- en sprinttoernooien (senioren) sinds `since`. */
export async function loadCases(since: string, onProgress: (s: string) => void): Promise<Case[]> {
  const run = pool(3), today = new Date().toISOString().slice(0, 10), out: Case[] = [];
  for (const src of ["knsb", "isu"] as Src[]) {
    const evs: IsuEvent[] = [];
    for (let p = 1; p <= 4; p++) { const r = await listEventsPage(src, p); evs.push(...r.results); if (!r.next || r.results.some((e) => e.start < since)) break; }
    // Honderden aanvragen: niet doen terwijl de bron een wedstrijd live bijhoudt
    const busy = evs.find((e) => e.start <= today && e.end >= today && !e.isCancelled);
    if (busy) throw new Error(`vandaag is ${busy.name}. Probeer het op een dag zonder wedstrijd, zodat de live-uitslagen niet vertragen.`);
    const list = evs.filter((e) => e.start >= since && e.end <= today && !e.isCancelled && !e.tags.includes("junior") && e.tags.some((t) => t === "all-round" || t === "sprint"));
    for (const [n, ev] of list.entries()) {
      onProgress(`${src.toUpperCase()} ${n + 1}/${list.length}: ${ev.name}`);
      try {
        const [comps, chs] = await Promise.all([listCompetitions(src, ev.isuId), listChampionships(src, ev.isuId)]);
        for (const ch of chs.filter((c) => c.stages.length === 4)) {
          const nrs = ch.stages.map((s) => stageNr(s.competition));
          const res = new Map<number, IsuResult[]>(), pbs = new Map<number, Map<number, number>>();
          await Promise.all(nrs.flatMap((k) => [run(() => getResults(src, ev.isuId, k)).then((r) => res.set(k, r)), run(() => getPersonalBests(src, ev.isuId, k)).then((m) => pbs.set(k, m), () => {})]));
          const ids = [...new Set([...res.values()].flat().flatMap((r) => (r.competitor.skater ? [r.competitor.skater.id] : [])))];
          const bests = new Map<number, Map<string, PrBest>>();
          await Promise.all(ids.map((id) => run(() => getSkaterBests(src, id)).then((m) => bests.set(id, m), () => {})));
          const x = buildOddsInput(buildStages(ch, comps, res), pbs, bests, ev.track.altitude ?? null);
          const order = finalOrder(x);
          if (order && order.length >= 3) out.push({ id: `${src}:${ev.isuId}:${ch.identifier}`, label: `${ev.name} ${ev.start.slice(0, 4)} · ${ch.type} ${ch.category}`, start: ev.start, x, order });
        }
      } catch (e) { onProgress(`${ev.name}: ${(e as Error).message}`); }
    }
  }
  return out;
}

/** Parameters zoeken die de gereden tijden het best verklaren (coördinaatsgewijs). */
export async function fit(cases: Case[], start: OddsParams): Promise<OddsParams> {
  const ll = (p: OddsParams) => cases.reduce((s, c) => s + logLik(c.x, p), 0);
  let p = { ...start }, best = ll(p);
  const keys = Object.keys(start) as (keyof OddsParams)[];
  for (let step = 0.004; step > 0.0002; step /= 2) {
    for (let moved = true, n = 0; moved && n < 20; n++) {
      moved = false;
      for (const k of keys) for (const s of [step, -step]) {
        const q = { ...p, [k]: p[k] + s };
        if (k[0] !== "m" && q[k] < 0.0005) continue;
        const v = ll(q);
        if (v > best + 1e-6) { best = v; p = q; moved = true; }
      }
      await new Promise((r) => setTimeout(r));
    }
  }
  return p;
}

export interface Row { c: Case; at: Checkpoint; kind: string; p: { nr: number; win: number; podium: number }[] }
/** Kansen op vaste momenten: vooraf, en halverwege en aan het eind van elke afstand behalve de laatste */
export async function replay(cases: Case[], p: OddsParams): Promise<Row[]> {
  const out: Row[] = [];
  for (const c of cases) {
    const all = checkpoints(c.x);
    for (let k = 0; k < 4; k++) {
      const s = all.filter((a) => a.stage === k && a.pair > 0);
      const pick: [string, Checkpoint | undefined][] = [...(k === 0 ? [["vooraf", all[0]] as [string, Checkpoint]] : []), [`halverwege ${k + 1}`, s[Math.floor(s.length / 2) - 1]], ...(k < 3 ? [[`na ${k + 1}`, s.at(-1)] as [string, Checkpoint | undefined]] : [])];
      for (const [kind, at] of pick) if (at) out.push({ c, at, kind, p: [...odds(c.x, at, p, 2000)].map(([nr, o]) => ({ nr, ...o })) });
    }
    await new Promise((r) => setTimeout(r));
  }
  return out;
}

/** Hoe vaak kwam het uit, per kansklasse */
export function calibration(rows: Row[], what: "win" | "podium") {
  const edges = [0, 0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0001];
  return edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1];
    const hit = rows.flatMap((r) => r.p.filter((x) => x[what] >= lo && x[what] < hi).map((x) => ({ p: x[what], ok: what === "win" ? r.c.order[0] === x.nr : r.c.order.slice(0, 3).includes(x.nr) })));
    return { lo, hi: Math.min(hi, 1), n: hit.length, said: hit.reduce((s, h) => s + h.p, 0) / (hit.length || 1), was: hit.filter((h) => h.ok).length / (hit.length || 1) };
  });
}
export function score(rows: Row[]) {
  const kinds = [...new Set(rows.map((r) => r.kind))];
  return kinds.map((kind) => {
    const l = rows.filter((r) => r.kind === kind);
    const pw = l.map((r) => r.p.find((x) => x.nr === r.c.order[0])?.win ?? 0);
    // Vergelijking: wie staat eerste in het klassement van wie alles tot dan toe gereden heeft
    const leader = l.map((r) => {
      const done = r.at.pair === r.c.x.pairs[r.at.stage].at(-1) ? r.at.stage + 1 : r.at.stage;
      const t = r.c.x.riders.filter((q) => q.time.slice(0, done).every((v) => v != null)).map((q) => ({ nr: q.nr, t: q.time.slice(0, done).reduce<number>((s, v, d) => s + v! / r.c.x.factor[d], 0) })).sort((a, b) => a.t - b.t);
      return done > 0 && t[0]?.nr === r.c.order[0];
    });
    return {
      kind, n: l.length, fav: l.filter((r) => [...r.p].sort((a, b) => b.win - a.win)[0].nr === r.c.order[0]).length, leader: leader.filter(Boolean).length,
      favP: l.reduce((s, r) => s + Math.max(...r.p.map((x) => x.win)), 0) / l.length, log: -pw.reduce((s, x) => s + Math.log(Math.max(x, 0.0005)), 0) / l.length,
    };
  });
}
