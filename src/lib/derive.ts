import type { RaceSnapshot, Rider, Standing } from "./schema";

export type GroupKind = "kop" | "achtervolging" | "peloton" | "achter" | "gelost";

export interface RaceGroup {
  id: number;
  kind: GroupKind;
  label: string;
  members: Standing[];
  lapsDown: number;
  /** Achterstand van de eerste rijder in de groep op de leider (s); null bij ronde-achterstand */
  gap: number | null;
  /** Rijders die op het ijs in deze groep rijden, maar op de teller een of meer ronden minder hebben */
  guests?: Guest[];
}

export interface Guest {
  rider: Standing;
  /** Ronden minder dan de groep */
  down: number;
  /** Ronde waarin hij zich liet terugzakken; null = gewoon gedubbeld en aangehaakt */
  droppedAt: number | null;
}

/**
 * Terugzakken: een rijder laat zich (bijna) een ronde inlopen om in een groep achter hem, of in een kopgroep die
 * hem inhaalt, ploeggenoten te helpen. Op de teller zit hij dan een ronde achter, op het ijs rijdt hij mee.
 * Herkenning: bij zijn laatste passages kwam hij samen met die groep over de streep, met een ronde minder.
 * Een losse, veel langzamere ronde kort daarvoor maakt er terugzakken van in plaats van gedubbeld worden.
 */
export function findGuests(groups: RaceGroup[], standings: Standing[], history: Map<number, LapPoint[]>): Map<RaceGroup, Guest[]> {
  const found = new Map<RaceGroup, Guest[]>();
  const taken = new Set<number>();
  for (const g of groups) {
    if (g.kind === "gelost") continue;
    // Passages van de groep per ronde
    const span = new Map<number, [number, number]>();
    for (const r of g.members) for (const p of (history.get(r.nr) ?? []).slice(-6)) {
      if (p.time == null) continue;
      const s = span.get(p.lap);
      span.set(p.lap, s ? [Math.min(s[0], p.time), Math.max(s[1], p.time)] : [p.time, p.time]);
    }
    const inGroup = new Set(g.members.map((r) => r.nr));
    const list: Guest[] = [];
    for (const r of standings) {
      if (inGroup.has(r.nr) || taken.has(r.nr) || isOut(r, standings[0])) continue;
      const own = history.get(r.nr) ?? [];
      const last = own.slice(-3).reverse();
      for (const down of [1, 2, 3]) {
        const seen = last.flatMap((p) => { const s = span.get(p.lap + down); return s && p.time != null ? [p.time >= s[0] - 0.8 && p.time <= s[1] + 1.5] : []; });
        if (seen.length < 2 || !seen[0] || !seen[1]) continue;
        const laps = own.slice(-25).filter((p) => p.lapTime != null);
        const mid = laps.map((p) => p.lapTime!).sort((a, b) => a - b)[laps.length >> 1] ?? 30;
        const slow = laps.findLast((p) => p.lapTime! > mid * 1.25 && p.lapTime! > mid + 8);
        list.push({ rider: r, down, droppedAt: slow?.lap ?? null });
        break;
      }
    }
    // Rijdt de kopgroep door het hele peloton heen, dan is niet het peloton te gast: dan alleen wie zich liet zakken
    const keep = list.length > Math.max(3, g.members.length / 2) ? list.filter((x) => x.droppedAt != null) : list;
    if (keep.length && keep.length <= Math.max(6, g.members.length)) { found.set(g, keep); keep.forEach((x) => taken.add(x.rider.nr)); }
  }
  return found;
}

/** Groepen met rijders die op een ronde achterstand meerijden bij de groep waar ze op het ijs zitten. */
export function groupsOnIce(standings: Standing[], history: Map<number, LapPoint[]>): RaceGroup[] {
  const first = deriveGroups(standings);
  const guests = findGuests(first, standings, history);
  if (!guests.size) return first;
  const away = new Set([...guests.values()].flat().map((x) => x.rider.nr));
  const groups = deriveGroups(standings.filter((r) => !away.has(r.nr)));
  for (const [host, list] of guests) {
    const nrs = new Set(host.members.filter((r) => !away.has(r.nr)).map((r) => r.nr));
    const g = groups.find((x) => x.members.some((r) => nrs.has(r.nr)));
    if (g) g.guests = [...(g.guests ?? []), ...list];
  }
  return groups;
}

/**
 * Groepsindeling zoals de bron die aangeeft: een nieuwe groep begint waar
 * "Verschil" (gat naar de rijder ervoor) is ingevuld, of waar de ronde-achterstand wisselt.
 * Een minimum gat (s) kan extra breuken forceren als de bron geen verschil invult.
 */
export function deriveGroups(standings: Standing[], minGap = 1.0): RaceGroup[] {
  const sorted = [...standings].sort((a, b) => a.pos - b.pos);
  const out = sorted.filter((r) => isOut(r, sorted[0]));
  const rows = sorted.filter((r) => !isOut(r, sorted[0]));
  const groups = groupRows(rows, minGap);
  if (out.length) groups.push({ id: groups.length, kind: "gelost", label: `Uit koers (${out.length})`, members: out, lapsDown: out[0].lapsDown, gap: null });
  return groups;
}

/** Uitgestapt: minstens twee ronden achter én al ruim twee ronden niet meer langsgekomen. */
export function isOut(r: Standing, leader: Standing | undefined) {
  if (!leader || leader.time == null || r.time == null || r.lapsDown < 2) return false;
  return leader.time - r.time > Math.max(90, 2.5 * (leader.lastLap ?? 0));
}

function groupRows(rows: Standing[], minGap: number): RaceGroup[] {
  if (!rows.length) return [];
  const raw: Standing[][] = [];
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    const gapBreak =
      prev && r.gap != null && prev.lapsDown === r.lapsDown &&
      (r.gap - (prev.gap ?? 0)) >= minGap;
    if (!prev || r.diffAhead != null || r.lapsDown !== prev.lapsDown || gapBreak) raw.push([r]);
    else raw[raw.length - 1].push(r);
  });

  const pelotonIdx = raw.reduce((best, g, i) => (g.length > raw[best].length ? i : best), 0);
  // Losse rijders achter het peloton met meer ronde-achterstand samenvoegen tot één "Gelost"-groep
  const pelLaps = raw[pelotonIdx]?.[0].lapsDown ?? 0;
  const firstLost = raw.findIndex((g, i) => i > pelotonIdx && g[0].lapsDown > pelLaps);
  if (firstLost > 0) raw.splice(firstLost, raw.length - firstLost, raw.slice(firstLost).flat());
  let chaseNo = 0;

  return raw.map((members, i) => {
    const first = members[0];
    let kind: GroupKind;
    if (i === 0) kind = "kop";
    else if (i === pelotonIdx && members.length >= 5) kind = "peloton";
    else if (i < pelotonIdx || (i === pelotonIdx && first.lapsDown === 0)) kind = "achtervolging";
    else kind = first.lapsDown > raw[pelotonIdx][0].lapsDown ? "gelost" : "achter";

    let label: string;
    if (kind === "kop") label = members.length === 1 ? "Solo kop" : `Kopgroep (${members.length})`;
    else if (kind === "peloton") label = `Peloton (${members.length})`;
    else if (kind === "achtervolging") label = `Achtervolging ${++chaseNo} (${members.length})`;
    else label = `${kind === "gelost" ? "Gelost" : "Achter peloton"} (${members.length})`;

    return { id: i, kind, label, members, lapsDown: first.lapsDown, gap: first.gap };
  });
}

export interface TeamRow {
  sponsor: string;
  riders: number;
  inFront: number;
  bestPos: number;
  names: string[];
}

/** Ploegoverzicht: hoeveel rijders per sponsor, en hoeveel daarvan in de kopgroep zitten. */
export function deriveTeams(standings: Standing[], riders: Rider[], groups: RaceGroup[]): TeamRow[] {
  const sponsorOf = new Map(riders.map((r) => [r.nr, r.sponsor?.trim() || "Zonder ploeg"]));
  const front = new Set(groups[0]?.members.map((m) => m.nr) ?? []);
  const map = new Map<string, TeamRow>();
  for (const s of standings) {
    const sp = sponsorOf.get(s.nr) ?? "Onbekend";
    const row = map.get(sp) ?? { sponsor: sp, riders: 0, inFront: 0, bestPos: Infinity, names: [] };
    row.riders++;
    if (front.has(s.nr)) row.inFront++;
    row.bestPos = Math.min(row.bestPos, s.pos);
    row.names.push(s.name);
    map.set(sp, row);
  }
  return [...map.values()].sort((a, b) => b.inFront - a.inFront || a.bestPos - b.bestPos);
}

export interface LapPoint {
  lap: number;
  /** Totale tijd bij passage */
  time: number | null;
  lapTime: number | null;
  pos: number;
}

/**
 * Rondehistorie per rijder, opgebouwd uit opeenvolgende snapshots.
 * De bron toont alleen de actuele toestand; historie ontstaat pas door te blijven pollen.
 */
export function deriveLapHistory(snapshots: RaceSnapshot[]): Map<number, LapPoint[]> {
  const byRider = new Map<number, Map<number, LapPoint>>();
  for (const snap of snapshots) {
    for (const s of snap.standings) {
      const m = byRider.get(s.nr) ?? new Map<number, LapPoint>();
      m.set(s.laps, { lap: s.laps, time: s.time, lapTime: s.lastLap, pos: s.pos });
      byRider.set(s.nr, m);
    }
  }
  const out = new Map<number, LapPoint[]>();
  byRider.forEach((m, nr) => out.set(nr, [...m.values()].sort((a, b) => a.lap - b.lap)));
  return out;
}

/** Achterstand op de snelste passage per ronde (s), per gevolgde rijder. */
export function gapByLap(history: Map<number, LapPoint[]>, nrs: number[]) {
  const best = new Map<number, number>();
  history.forEach((pts) =>
    pts.forEach((p) => {
      if (p.time != null) best.set(p.lap, Math.min(best.get(p.lap) ?? Infinity, p.time));
    }),
  );
  const laps = [...best.keys()].sort((a, b) => a - b);
  return laps.map((lap) => {
    const row: Record<string, number | null> = { lap };
    for (const nr of nrs) {
      const p = history.get(nr)?.find((x) => x.lap === lap);
      row[`r${nr}`] = p?.time != null ? +(p.time - best.get(lap)!).toFixed(3) : null;
    }
    return row;
  });
}

/** Eenvoudige hash om identieke snapshots niet dubbel op te slaan. */
export function snapshotFingerprint(s: RaceSnapshot): string {
  return s.standings.map((r) => `${r.nr}:${r.laps}:${r.time ?? ""}`).join("|");
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Tempo per ronde: snelste en mediane rondetijd van alle rijders die die ronde reden.
 * Een dalende mediaan = het peloton versnelt (jacht, aanval); een uitschieter van de snelste = demarrage.
 */
export function lapTempo(history: Map<number, LapPoint[]>, minRiders = 5) {
  const byLap = new Map<number, number[]>();
  history.forEach((pts) =>
    pts.forEach((p) => {
      if (p.lapTime != null && p.lapTime > 20 && p.lapTime < 60) {
        const l = byLap.get(p.lap) ?? [];
        l.push(p.lapTime);
        byLap.set(p.lap, l);
      }
    }),
  );
  return [...byLap.entries()]
    .filter(([, l]) => l.length >= minRiders)
    .sort((a, b) => a[0] - b[0])
    .map(([lap, l]) => ({ lap, snelste: +Math.min(...l).toFixed(3), mediaan: +median(l)!.toFixed(3) }));
}

/**
 * Voorsprong per ronde: per ronde de passages op tijd sorteren, groepen splitsen bij gaten ≥ minGap,
 * en de achterstand van de kop van het peloton op de eerste passage nemen.
 * Alleen rondes waarin minstens de helft van de rijders die nog in koers zijn gepasseerd is.
 */
export function frontLead(history: Map<number, LapPoint[]>, minGap = 1) {
  const byLap = new Map<number, number[]>();
  history.forEach((pts) => pts.forEach((p) => {
    if (p.time == null) return;
    const l = byLap.get(p.lap) ?? [];
    l.push(p.time);
    byLap.set(p.lap, l);
  }));
  const last = [...history.values()].map((l) => l.at(-1)?.lap ?? 0);
  const out: { lap: number; voorsprong: number; kopgroep: number }[] = [];
  const split = (ts: number[]) => ts.reduce<number[][]>((g, t, i) => {
    if (i === 0 || t - ts[i - 1] >= minGap) g.push([t]); else g[g.length - 1].push(t);
    return g;
  }, []);
  const largest = (g: number[][]) => g.reduce((b, x) => (x.length > b.length ? x : b), g[0]);
  let prev = { voorsprong: 0, size: 0 };
  for (const [lap, ts] of [...byLap.entries()].sort((a, b) => a[0] - b[0])) {
    // Alleen wie toen nog reed telt mee; uitgestapte rijders maken het veld kleiner
    const racing = last.filter((x) => x >= lap - 2).length;
    if (ts.length < Math.max(5, racing / 2)) continue;
    ts.sort((a, b) => a - b);

    if (prev.voorsprong > 10) {
      // De kopgroep is al weg: zoek de grote gaten (≥5 s) met aan beide kanten genoeg rijders, zodat één foute
      // tijd of losse achterblijver niet telt, en neem het gat dat het best aansluit op de vorige ronde
      const min = Math.min(3, prev.size);
      let best: { voorsprong: number; size: number } | null = null;
      for (let i = min; i <= ts.length - 3; i++) {
        if (ts[i] - ts[i - 1] < 5) continue;
        const voorsprong = +(largest(split(ts.slice(i)))[0] - largest(split(ts.slice(0, i)))[0]).toFixed(2);
        if (!best || Math.abs(voorsprong - prev.voorsprong) < Math.abs(best.voorsprong - prev.voorsprong)) best = { voorsprong, size: i };
      }
      if (best) {
        out.push({ lap, voorsprong: best.voorsprong, kopgroep: best.size });
        prev = best;
        continue;
      }
      // Alleen de koplopers zijn langs (of er rijdt niemand meer achter): geen voorsprong te bepalen
      if (ts.length <= prev.size + 3) continue;
    }

    const groups = split(ts);
    const front = groups[0];
    // Zit de helft of meer vooraan, dan is dat het peloton zelf; anders is het de grootste groep daarachter
    const none = groups.length === 1 || front.length >= ts.length / 2;
    const voorsprong = none ? 0 : +(largest(groups.slice(1))[0] - ts[0]).toFixed(2);
    out.push({ lap, voorsprong, kopgroep: none ? 0 : front.length });
    prev = { voorsprong, size: front.length };
  }
  return out;
}

/**
 * Corrigeert de "ronde-achterstand" van de bron. Zodra de leider over de streep gaat, telt de bron
 * iedereen die nog niet gepasseerd is als "1 rnd" achter — ook een peloton op 5 s. Hier rekenen we
 * de achterstand uit op de passage van de leider in dezelfde ronde als de rijder:
 *   gap = tijd rijder (ronde L) − tijd leider (ronde L)
 * De leidertijd in ronde L komt uit de historie, of wordt geschat met zijn laatste rondetijd.
 * Pas bij een gap ≥ één rondetijd is een rijder echt een ronde (of meer) achter.
 */
export function correctGaps(standings: Standing[], history?: Map<number, LapPoint[]>, minGap = 1): Standing[] {
  if (!standings.length) return standings;
  const leader = [...standings].sort((a, b) => b.laps - a.laps || (a.time ?? Infinity) - (b.time ?? Infinity))[0];
  if (leader.time == null) return standings;
  const lt = leader.lastLap && leader.lastLap > 15 ? leader.lastLap : 30;
  const hist = new Map((history?.get(leader.nr) ?? []).map((p) => [p.lap, p.time]));
  // Snelste passage per ronde over het hele veld (robuust als de leider wisselt)
  const best = new Map<number, number>();
  history?.forEach((pts) => pts.forEach((p) => { if (p.time != null) best.set(p.lap, Math.min(best.get(p.lap) ?? Infinity, p.time)); }));
  const latest = Math.max(...standings.map((s) => s.time ?? 0));
  const leaderAt = (lap: number) =>
    best.get(lap) ?? hist.get(lap) ?? leader.time! - (leader.laps - lap) * lt;

  const rows = standings.map((s) => {
    if (s.time == null) return { ...s, est: Infinity };
    const raw = s.time - leaderAt(s.laps);
    const down = leader.laps - s.laps;
    // Echte ronde-achterstand: hoeveel volle rondetijden zit hij achter de leider?
    // Alleen als hij ook binnen ~een ronde weer langs moet komen (anders is hij gestopt of echt gedubbeld)
    // Gedubbelden lopen hooguit één passage achter op de teller, dus nooit meer dan één ronde corrigeren.
    const riding = raw >= 0 && latest - s.time < lt * 1.2;
    const lapsDown = down > 0 && riding ? Math.min(down, Math.max(down - 1, Math.floor(raw / lt + 0.1))) : down;
    const est = lapsDown ? lapsDown * 1000 + raw : raw;
    return { ...s, lapsDown, gap: lapsDown ? null : Math.max(0, +raw.toFixed(3)), est };
  });
  rows.sort((a, b) => a.est - b.est);
  return rows.map(({ est: _e, ...s }, i, arr) => {
    const prev = arr[i - 1];
    const d = prev && prev.lapsDown === s.lapsDown && s.gap != null && prev.gap != null ? s.gap - prev.gap : null;
    return { ...s, pos: i + 1, gap: i === 0 ? null : s.gap, diffAhead: d != null && d >= minGap ? +d.toFixed(3) : null };
  });
}

export interface LeadRow {
  nr: number;
  /** Ronden als eerste over de streep (kop van de koers) */
  raceLead: number;
  /** Ronden als eerste van een groep (≥ 2 rijders), inclusief kop van de koers */
  groupLead: number;
  /** Ronden waarvan we de passage kennen */
  laps: number;
}

/**
 * Kopwerk, afgeleid uit passages per ronde. Per ronde: sorteer passages op tijd, splits groepen bij
 * een gat ≥ minGap; de eerste van elke groep "deed die ronde het kopwerk" van die groep.
 * Benadering: het is wie als eerste over de finishlijn kwam, niet wie de hele ronde op kop reed.
 * Rondes waarin minder dan minRiders passeerden (bv. nog niet compleet) tellen niet mee.
 */
export function leadStats(history: Map<number, LapPoint[]>, minGap = 1, minRiders = 3): LeadRow[] {
  const byLap = new Map<number, { nr: number; t: number }[]>();
  history.forEach((pts, nr) =>
    pts.forEach((p) => {
      if (p.time == null) return;
      const l = byLap.get(p.lap) ?? [];
      l.push({ nr, t: p.time });
      byLap.set(p.lap, l);
    }),
  );
  const rows = new Map<number, LeadRow>();
  const row = (nr: number) => rows.get(nr) ?? (rows.set(nr, { nr, raceLead: 0, groupLead: 0, laps: 0 }), rows.get(nr)!);
  byLap.forEach((list) => {
    if (list.length < minRiders) return;
    list.sort((a, b) => a.t - b.t);
    list.forEach((x) => row(x.nr).laps++);
    row(list[0].nr).raceLead++;
    let start = 0;
    for (let i = 1; i <= list.length; i++) {
      if (i === list.length || list[i].t - list[i - 1].t >= minGap) {
        if (i - start >= 2) row(list[start].nr).groupLead++;
        start = i;
      }
    }
  });
  return [...rows.values()].filter((r) => r.groupLead || r.raceLead).sort((a, b) => b.groupLead - a.groupLead || b.raceLead - a.raceLead);
}

/** Kopwerk opgeteld per ploeg/land. */
export function leadByTeam(rows: LeadRow[], sponsorOf: Map<number, string | null>) {
  const m = new Map<string, { team: string; groupLead: number; raceLead: number; riders: number }>();
  for (const r of rows) {
    const team = sponsorOf.get(r.nr)?.trim() || "Zonder ploeg";
    const t = m.get(team) ?? { team, groupLead: 0, raceLead: 0, riders: 0 };
    t.groupLead += r.groupLead;
    t.raceLead += r.raceLead;
    t.riders++;
    m.set(team, t);
  }
  return [...m.values()].sort((a, b) => b.groupLead - a.groupLead);
}
