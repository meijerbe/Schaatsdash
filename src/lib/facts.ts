import { fmtTime, parseTime } from "./format";
import type { IsuResult } from "./isu";
import { skaterName } from "./isu";
import { isDone, pointsOf, type Stage } from "./allround";
import type { Pace } from "./prpace";
import type { Moment } from "./useOdds";
import type { OddsInput } from "./odds";

/**
 * Weetjes per rit, zoals een commentator ze zou willen zien. Elk weetje volgt uit een vaste regel op de uitslagen.
 * `w` = hoe opvallend; `still` = geldt nu nog (een latere rijder kan het hebben verbeterd).
 */
export interface Fact { nr: number; pair: number; text: string; w: number; still: boolean }
export interface Brief {
  nr: number; name: string; lane: string | null; res: IsuResult;
  /** plaats en achterstand (s, op deze afstand) vóór deze afstand */ pos: number | null; gap: number | null;
  /** tijd voor de leiding / het podium, gemeten aan wie vóór deze rit klaar was */ needLead: number | null; needPodium: number | null;
  pb: number | null; pace: Pace | null; form: number | null; win: number | null;
}

/** "Jade Groenewoud" → "J. Groenewoud" */
export const initials = (n: string) => { const [first, ...rest] = n.split(" "); return rest.length ? `${first[0]}. ${rest.join(" ")}` : n; };
const cs = (r: IsuResult) => Math.floor(parseTime(r.time)! * 100 + 1e-6) / 100;
const sec = (d: number) => (Math.abs(d) >= 60 ? fmtTime(Math.abs(d), 2) : `${Math.abs(d).toFixed(2)} s`);
const pct = (p: number) => (p > 0 && p < 0.01 ? "<1%" : p < 1 && p > 0.99 ? ">99%" : `${Math.round(p * 100)}%`);
export const pairOf = (r: IsuResult) => r.startNumber ?? 0;
const nrOf = (r: IsuResult) => r.competitor.number;
const nameOf = (r: IsuResult) => initials(skaterName(r));

/** Punten vóór afstand k; null als een eerdere afstand ontbreekt */
function before(stages: Stage[], k: number) {
  const out = new Map<number, number>();
  for (const r of stages[k].results) {
    let sum = 0;
    for (let i = 0; i < k; i++) { const p = stages[i].results.find((x) => nrOf(x) === nrOf(r)); if (!p || !isDone(p)) { sum = NaN; break; } sum += pointsOf(parseTime(p.time)!, stages[i].factor); }
    out.set(nrOf(r), sum);
  }
  return out;
}

export function briefs(stages: Stage[], k: number, pair: number, paces: Map<number, Pace>, pbs: Map<number, number> | undefined, x: OddsInput | null, moments: Moment[]): Brief[] {
  const s = stages[k], prev = before(stages, k);
  const start = [...prev].filter(([, p]) => p === p).sort((a, b) => a[1] - b[1]);
  const done = s.results.filter((r) => isDone(r) && pairOf(r) < pair).map((r) => prev.get(nrOf(r))! + pointsOf(parseTime(r.time)!, s.factor)).filter((p) => p === p).sort((a, b) => a - b);
  // Laatste moment vóór deze rit
  const at = moments.filter((m) => m.at.stage < k || (m.at.stage === k && m.at.pair < pair)).at(-1);
  return s.results.filter((r) => pairOf(r) === pair).sort((a, b) => (a.startLane ?? "").localeCompare(b.startLane ?? "")).map((r) => {
    const nr = nrOf(r), p = prev.get(nr)!, id = r.competitor.skater?.id;
    const need = (t: number | undefined) => (t == null || p !== p ? null : Math.floor((t - p) * s.factor * 100 + 1e-6) / 100);
    const row = x?.riders.find((q) => q.nr === nr);
    const res = row ? row.time.slice(0, k).flatMap((t, i) => (t != null && row.xvar[i] === 0 ? [Math.log(t / row.base[i])] : [])) : [];
    const pos = k > 0 ? start.findIndex(([n]) => n === nr) : -1;
    return {
      nr, name: skaterName(r), lane: r.startLane ?? null, res: r,
      pos: pos >= 0 ? pos + 1 : null, gap: pos >= 0 ? (p - start[0][1]) * s.factor : null,
      needLead: need(done[0]), needPodium: done.length >= 3 ? need(done[2]) : null,
      pb: id != null ? pbs?.get(id) ?? null : null, pace: paces.get(nr) ?? null,
      form: res.length ? res.reduce((a, b) => a + b, 0) / res.length : null, win: at?.o.get(nr)?.win ?? null,
    };
  });
}

/** Onderlinge stand op de eerdere afstanden van dit toernooi */
export function headToHead(stages: Stage[], k: number, a: number, b: number): [number, number] {
  let x = 0, y = 0;
  for (let i = 0; i < k; i++) {
    const [ra, rb] = [a, b].map((n) => stages[i].results.find((r) => nrOf(r) === n && isDone(r)));
    if (ra && rb) { const d = parseTime(ra.time)! - parseTime(rb.time)!; if (d < 0) x++; else if (d > 0) y++; }
  }
  return [x, y];
}

export function stageFacts(stages: Stage[], k: number, paces: Map<number, Pace>, pbs: Map<number, number> | undefined, moments: Moment[], complete: boolean): Fact[] {
  const s = stages[k], n = s.comp?.distance.lapCount ?? 0, out: Fact[] = [];
  const prev = before(stages, k);
  const done = s.results.filter(isDone).sort((a, b) => pairOf(a) - pairOf(b));
  const lapsOf = (r: IsuResult) => r.laps.map((l) => parseTime(l.time) ?? NaN);
  const full = done.filter((r) => r.laps.length === n && lapsOf(r).every((l) => l === l));
  const add = (r: IsuResult, w: number, text: string, still = true) => out.push({ nr: nrOf(r), pair: pairOf(r), text, w, still });
  const tail = (still: boolean) => (!still ? "tot dan toe" : complete ? "van de afstand" : "tot nu toe");
  /** Laagste waarde tot dan toe, met minstens vier rijders om mee te vergelijken */
  const best = (list: IsuResult[], v: (r: IsuResult) => number, f: (r: IsuResult, still: boolean, second: IsuResult) => void) => {
    for (const r of list) {
      const others = list.filter((q) => q !== r && pairOf(q) <= pairOf(r));
      if (others.length < 4) continue;
      const second = others.reduce((a, b) => (v(b) < v(a) ? b : a));
      if (v(r) < v(second) - 1e-9) f(r, list.every((q) => q === r || v(r) <= v(q)), second);
    }
  };

  best(done, cs, (r, still, q) => add(r, 10, `Snelste tijd ${tail(still)}: ${fmtTime(cs(r), 2)}, ${sec(cs(q) - cs(r))} sneller dan ${nameOf(q)}.`, still));
  if (k > 0) {
    const tot = (r: IsuResult) => prev.get(nrOf(r))! + pointsOf(parseTime(r.time)!, s.factor);
    best(done.filter((r) => tot(r) === tot(r)), tot, (r, still, q) => {
      const lead = [...prev.values()].filter((p) => p === p).every((p) => prev.get(nrOf(r))! <= p);
      add(r, 9, `${lead ? "Blijft 1e in het klassement" : "Nieuwe klassementsleider"}, ${sec((tot(q) - tot(r)) * s.factor)} voor ${nameOf(q)}.`, still);
    });
  }
  if (n >= 3) best(full, (r) => lapsOf(r)[n - 1], (r, still) => add(r, 6, `Snelste slotronde ${tail(still)}: ${lapsOf(r)[n - 1].toFixed(1)}.`, still));
  best(full, (r) => lapsOf(r)[0], (r, still) => add(r, 4, `Snelste opening ${tail(still)}: ${lapsOf(r)[0].toFixed(2)}.`, still));
  if (n >= 5) {
    const decay = (r: IsuResult) => lapsOf(r)[n - 1] - lapsOf(r)[1];
    best(full, decay, (r, still) => { const d = decay(r); add(r, 5, `Minste verval ${tail(still)}: de laatste ronde was ${Math.abs(d).toFixed(1)} s ${d <= 0 ? "sneller" : "langzamer"} dan de eerste volle ronde.`, still); });
    best(full, (r) => -decay(r), (r, still) => { if (decay(r) > 2.5) add(r, 3, `Grootste verval ${tail(still)}: ${decay(r).toFixed(1)} s langzamer in de laatste dan in de eerste volle ronde.`, still); });
  }
  for (const r of done) {
    const id = r.competitor.skater?.id, pb = id != null ? pbs?.get(id) : undefined, p = paces.get(nrOf(r)), t = cs(r);
    const race = p?.race, where = race ? `${race.city} (${new Date(race.date).getFullYear()})` : null;
    if (pb != null && t < pb - 0.004) add(r, 8, `Persoonlijk record, ${sec(pb - t)} eraf.${where ? ` Het oude kwam uit ${where}.` : ""}`);
    else if (pb != null && p?.factor != null && p.factor > 1.001 && where && t < pb * p.factor * 0.997)
      add(r, t < pb * p.factor * 0.985 ? 5 : 3, `Geen PR, maar zo'n ${(pb * p.factor - t).toFixed(1)} s sneller dan het PR uit ${where} omgerekend naar deze baan.`);
    // Zelfde afstand eerder in het toernooi (sprint)
    const e = stages.slice(0, k).flatMap((q) => (q.factor === s.factor ? q.results.filter((v) => nrOf(v) === nrOf(r) && isDone(v)) : [])).at(-1);
    if (e && cs(e) - t >= 0.1) add(r, 4, `${sec(cs(e) - t)} sneller dan op de eerste ${s.comp?.distance.distance ?? ""} meter.`);
    const o = done.find((q) => q !== r && pairOf(q) === pairOf(r));
    if (o && s.results.filter((q) => pairOf(q) === pairOf(r)).length === 2) { const d = parseTime(o.time)! - parseTime(r.time)!; if (d > 0 && d <= 0.05) add(r, 4, `Wint de rit van ${nameOf(o)} met ${d.toFixed(3)} s.`); }
  }
  for (const r of s.results) if (r.status != null && r.status !== 0) add(r, 7, "Geen geldige tijd: gevallen, gediskwalificeerd of niet gestart. Telt niet meer mee in het klassement.");
  moments.forEach((m, i) => {
    if (m.at.stage !== k || m.at.pair === 0 || i === 0) return;
    for (const r of s.results.filter((q) => pairOf(q) === m.at.pair)) {
      const a = moments[i - 1].o.get(nrOf(r))?.win ?? 0, b = m.o.get(nrOf(r))?.win ?? 0;
      if (Math.abs(b - a) >= 0.08) add(r, 7, `Winkans ${b > a ? "stijgt" : "zakt"} van ${pct(a)} naar ${pct(b)}.`);
    }
  });
  return out.sort((a, b) => b.w - a.w);
}

/** Weetjes tijdens de rit, bij de laatste doorkomst */
export function liveFacts(s: Stage, r: IsuResult, p: Pace | null): string[] {
  const l = r.laps.at(-1), t = parseTime(l?.passageTime);
  if (!l || t == null || isDone(r)) return [];
  const out: string[] = [];
  const at = s.results.filter((q) => isDone(q)).flatMap((q) => { const v = parseTime(q.laps.find((z) => z.number === l.number)?.passageTime); return v == null ? [] : [{ q, v }]; }).sort((a, b) => a.v - b.v);
  if (at.length >= 4) {
    const rank = at.filter((q) => q.v < t).length + 1;
    out.push(rank === 1 ? `Snelste doorkomst ${l.number} tot nu toe, ${sec(at[0].v - t)} voor ${nameOf(at[0].q)}.` : `${rank}e tijd bij doorkomst ${l.number}, ${sec(t - at[0].v)} achter ${nameOf(at[0].q)}.`);
  }
  if (p?.dReal != null) out.push(`Ligt ${sec(p.dReal)} ${p.dReal < 0 ? "voor" : "achter"} op ${p.real ? "het eigen PR-schema" : "het geschatte PR-schema"}${p.dAdj != null && p.factor! > 1.001 ? `; omgerekend naar deze baan ${sec(p.dAdj)} ${p.dAdj < 0 ? "voor" : "achter"}` : ""}.`);
  return out;
}
