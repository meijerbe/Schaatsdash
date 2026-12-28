import { parseTime } from "./format";
import { isDone, type Stage } from "./allround";
import type { PrBest } from "./isu";

/**
 * Winkans in een allround- of sprinttoernooi.
 *
 * y = ln(tijd / richttijd), met als richttijd het PR omgerekend naar de hoogte van deze baan. Aanname:
 *   y = gemiddelde (per korte/lange afstand) + effect van de afstand vandaag (ijs, weer) + vorm van de rijder + toeval.
 * Alles is normaal verdeeld, dus wat al gereden is werkt exact door in de verwachting voor wat nog komt.
 * Daarna wordt de rest van het toernooi een paar duizend keer nagespeeld.
 * De parameters zijn geschat op 24 klassementen uit 2022-2025 en getoetst op 2026; zie #/winkans-check.
 */
export interface OddsParams { mShort: number; mLong: number; stage: number; form: number; sShort: number; sLong: number }
export const PARAMS: OddsParams = { mShort: 0.0027, mLong: 0.006, stage: 0.0045, form: 0.0097, sShort: 0.009, sLong: 0.0133 };
/** kans per rit op een val, diskwalificatie of afmelding */
const MISHAP = 0.01;
const PER_KM = 0.021;
export const SIMS = 4000;

export interface OddsRider {
  nr: number; name: string;
  base: number[]; /** extra onzekerheid (variantie) als het PR of de baan ervan niet bekend is */ xvar: number[];
  /** gereden tijd (s) */ time: (number | null)[];
  /** rit waarin hij reed of rijdt; null = niet op de startlijst */ pair: (number | null)[];
  out: (number | null)[];
}
export interface OddsInput { riders: OddsRider[]; factor: number[]; long: boolean[]; listed: boolean[]; pairs: number[][] }
/** stand na rit `pair` van afstand `stage`; pair 0 = vóór de eerste rit */
export interface Checkpoint { stage: number; pair: number }
export interface Odds { win: number; podium: number }

export function buildOddsInput(stages: Stage[], pbs: Map<number, Map<number, number>>, bests: Map<number, Map<string, PrBest>>, altitude: number | null): OddsInput {
  const all = new Map<number, OddsRider>(), ids = new Map<number, number | null>();
  for (const [i, s] of stages.entries()) for (const r of s.results) {
    const nr = r.competitor.number, sk = r.competitor.skater;
    const row = all.get(nr) ?? { nr, name: sk ? `${sk.firstName} ${sk.lastName}` : `#${nr}`, base: stages.map(() => NaN), xvar: stages.map(() => 0), time: stages.map(() => null), pair: stages.map(() => null), out: stages.map(() => null) };
    all.set(nr, row); ids.set(nr, sk?.id ?? null);
    row.pair[i] = r.startNumber ?? 0;
    if (isDone(r)) row.time[i] = Math.floor(parseTime(r.time)! * 100 + 1e-6) / 100;
    else if (r.status != null && r.status !== 0) row.out[i] = r.status;
  }
  const riders = [...all.values()];
  stages.forEach((s, i) => {
    for (const r of riders) {
      const id = ids.get(r.nr), pb = id != null ? pbs.get(s.nr)?.get(id) : undefined;
      if (pb == null) continue;
      const best = id != null ? bests.get(id)?.get(s.comp?.distance.identifier ?? "") : undefined;
      // Baan van het PR onbekend (bv. omdat het inmiddels verbeterd is): neem een tussenhoogte, met meer onzekerheid
      const known = best != null && best.altitude != null && altitude != null && Math.abs(best.time - pb) < 0.015;
      r.base[i] = pb * (1 + PER_KM * (known ? best.altitude! - altitude! : 450) / 1000);
      r.xvar[i] = known ? 0 : 0.008 ** 2;
    }
    // Geen PR: reken als een rijder in het onderste kwart van het veld, met ruime marge
    const known = riders.map((r) => r.base[i]).filter((x) => x === x).sort((a, b) => a - b);
    const low = known[Math.floor(known.length * 0.75)];
    for (const r of riders) if (r.base[i] !== r.base[i] && low) { r.base[i] = low; r.xvar[i] = 0.03 ** 2; }
  });
  return {
    riders: riders.filter((r) => r.base.every((x) => x === x)), factor: stages.map((s) => s.factor), long: stages.map((s) => s.factor >= 6),
    listed: stages.map((s) => s.results.length > 0),
    pairs: stages.map((s) => [...new Set(s.results.map((r) => r.startNumber ?? 0))].sort((a, b) => a - b)),
  };
}

/** Alle momenten tot nu toe: vóór de start, na elke afgeronde rit, en zodra de startlijst van de slotafstand er is. */
export function checkpoints(x: OddsInput): Checkpoint[] {
  const out: Checkpoint[] = [{ stage: 0, pair: 0 }];
  for (let k = 0; k < x.pairs.length; k++) {
    if (!x.listed[k]) break;
    if (k === x.pairs.length - 1 && k > 0) out.push({ stage: k, pair: 0 });
    for (const p of x.pairs[k]) {
      if (x.riders.some((r) => r.pair[k] === p && r.time[k] == null && r.out[k] == null)) return out;
      out.push({ stage: k, pair: p });
    }
  }
  return out;
}

const seen = (r: OddsRider, i: number, c: Checkpoint) => i < c.stage || (i === c.stage && (r.pair[i] ?? 1e9) <= c.pair);
/** Vóór dit moment uitgevallen, of niet geplaatst voor een afstand waarvan de startlijst bekend was */
const gone = (r: OddsRider, x: OddsInput, c: Checkpoint) =>
  x.factor.some((_, i) => (x.listed[i] && i <= c.stage && r.pair[i] == null) || (seen(r, i, c) && r.pair[i] != null && r.time[i] == null));

interface Cell { i: number; d: number; v: number }
const mean = (d: number, x: OddsInput, p: OddsParams) => (x.long[d] ? p.mLong : p.mShort);
const cov = (a: Cell, b: Cell, p: OddsParams) => (a.d === b.d ? p.stage ** 2 : 0) + (a.i === b.i ? p.form ** 2 : 0) + (a === b ? a.v : 0);
function cells(x: OddsInput, p: OddsParams, keep: (r: OddsRider, d: number) => boolean): Cell[] {
  return x.riders.flatMap((r, i) => x.factor.flatMap((_, d) => (keep(r, d) ? [{ i, d, v: (x.long[d] ? p.sLong : p.sShort) ** 2 + r.xvar[d] }] : [])));
}
/** Cholesky-factor (onderdriehoek), rij voor rij */
function chol(n: number, at: (i: number, j: number) => number): Float64Array[] {
  const L: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const row = (L[i] = new Float64Array(i + 1));
    for (let j = 0; j <= i; j++) {
      let s = at(i, j); const lj = L[j];
      for (let k = 0; k < j; k++) s -= row[k] * lj[k];
      row[j] = i === j ? Math.sqrt(Math.max(s, 1e-14)) : s / lj[j];
    }
  }
  return L;
}
const forward = (L: Float64Array[], b: number[]) => { const z = new Float64Array(b.length); for (let i = 0; i < b.length; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * z[k]; z[i] = s / L[i][i]; } return z; };
/** Eén mislukte rit (val, stuk gereden) mag het beeld van de vorm niet volledig bepalen */
const clip = (y: number) => Math.max(-0.05, Math.min(0.06, y));
const yOf = (r: OddsRider, d: number, m: number) => clip(Math.log(r.time[d]! / r.base[d]) - m);

/** Log-aannemelijkheid van alle gereden tijden, om de parameters mee te schatten */
export function logLik(x: OddsInput, p: OddsParams): number {
  const O = cells(x, p, (r, d) => r.time[d] != null);
  if (!O.length) return 0;
  const L = chol(O.length, (a, b) => cov(O[a], O[b], p));
  const z = forward(L, O.map((o) => yOf(x.riders[o.i], o.d, mean(o.d, x, p))));
  return -0.5 * z.reduce((s, v) => s + v * v, 0) - L.reduce((s, r, i) => s + Math.log(r[i]), 0);
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Kans op winst en podium op moment `c`. Vaste seed: dezelfde stand geeft altijd dezelfde kans. */
export function odds(x: OddsInput, c: Checkpoint, p: OddsParams = PARAMS, sims = SIMS): Map<number, Odds> {
  const alive = x.riders.map((r) => !gone(r, x, c));
  const O = cells(x, p, (r, d) => seen(r, d, c) && r.time[d] != null);
  const M = cells(x, p, (r, d) => !seen(r, d, c)).filter((m) => alive[m.i]);
  const LO = chol(O.length, (a, b) => cov(O[a], O[b], p));
  const zO = forward(LO, O.map((o) => yOf(x.riders[o.i], o.d, mean(o.d, x, p))));
  const W = M.map((m) => forward(LO, O.map((o) => cov(m, o, p))));
  const dot = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const mu = M.map((m, i) => mean(m.d, x, p) + dot(W[i], zO));
  const LM = chol(M.length, (a, b) => cov(M[a], M[b], p) - dot(W[a], W[b]));
  const fixed = x.riders.map((r) => x.factor.reduce((s, f, d) => s + (seen(r, d, c) && r.time[d] != null ? r.time[d]! / f : 0), 0));
  const scale = M.map((m) => x.riders[m.i].base[m.d] / x.factor[m.d]);
  const rand = rng(20261228), win = new Float64Array(x.riders.length), pod = new Float64Array(x.riders.length);
  const e = new Float64Array(M.length), tot = new Float64Array(x.riders.length);
  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < e.length; i += 2) {
      const r = Math.sqrt(-2 * Math.log(1 - rand())), t = 2 * Math.PI * rand();
      e[i] = r * Math.cos(t); if (i + 1 < e.length) e[i + 1] = r * Math.sin(t);
    }
    for (let i = 0; i < tot.length; i++) tot[i] = alive[i] ? fixed[i] : Infinity;
    for (let i = 0; i < M.length; i++) {
      let y = mu[i]; const row = LM[i];
      for (let k = 0; k <= i; k++) y += row[k] * e[k];
      tot[M[i].i] += rand() < MISHAP ? Infinity : scale[i] * Math.exp(y);
    }
    let a = -1, b = -1, d = -1;
    for (let i = 0; i < tot.length; i++) {
      const t = tot[i]; if (t === Infinity) continue;
      if (a < 0 || t < tot[a]) { d = b; b = a; a = i; } else if (b < 0 || t < tot[b]) { d = b; b = i; } else if (d < 0 || t < tot[d]) d = i;
    }
    if (a >= 0) { win[a]++; pod[a]++; } if (b >= 0) pod[b]++; if (d >= 0) pod[d]++;
  }
  return new Map(x.riders.map((r, i) => [r.nr, { win: win[i] / sims, podium: pod[i] / sims }]));
}

/** Einduitslag (startnummers op volgorde), of null als het toernooi nog loopt */
export function finalOrder(x: OddsInput): number[] | null {
  const last = x.factor.length - 1;
  if (!x.listed[last] || x.riders.some((r) => r.pair[last] != null && r.time[last] == null && r.out[last] == null)) return null;
  return x.riders.filter((r) => r.time.every((t) => t != null))
    .map((r) => ({ nr: r.nr, t: r.time.reduce<number>((s, t, d) => s + t! / x.factor[d], 0) })).sort((a, b) => a.t - b.t).map((r) => r.nr);
}
