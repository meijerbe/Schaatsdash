import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, saveLive, type Passage } from "./db";
import { fetchLive } from "./source";
import { fetchServerRace, type ServerRace } from "./server";
import { DdpClient, toSnapshot, toTracks } from "./livemarathon";
import { correctGaps, groupsOnIce, deriveLapHistory, deriveTeams, isOut, type LapPoint, type RaceGroup } from "./derive";
import { shortNames } from "./format";
import { isPreviousRace, raceKey, type RaceSnapshot } from "./schema";
import { BREDA_DEMO } from "@/data/breda-demo";

export function useStored<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* opslag niet beschikbaar */ }
  }, [key, v]);
  return [v, setV] as const;
}

export function useTheme() {
  const [theme, setTheme] = useStored<"dark" | "light">("sd-theme", "dark");
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return { theme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}

/** Volgt een mediaquery, bv. "(min-width: 1280px)" */
export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query), f = () => setOn(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [query]);
  return on;
}

/** Gevolgde rijders (startnummers), per browser bewaard. */
export function useFollow() {
  const [list, setList] = useStored<number[]>("sd-follow", []);
  const set = useMemo(() => new Set(list), [list]);
  const toggle = useCallback(
    (nr: number) => setList((l) => (l.includes(nr) ? l.filter((x) => x !== nr) : [...l, nr])),
    [setList],
  );
  return { follow: set, followList: list, toggle };
}

/** Als useFollow, maar per toernooi en categorie: startnummers betekenen elk toernooi iemand anders. */
export function useScopedFollow(scope: string) {
  const [rec, setRec] = useStored<Record<string, number[]>>("sd-follow-toernooi", {});
  const list = rec[scope];
  const followList = useMemo(() => list ?? [], [list]);
  const follow = useMemo(() => new Set(followList), [followList]);
  const toggle = useCallback(
    (nr: number) => setRec((r) => {
      const l = r[scope] ?? [];
      return { ...r, [scope]: l.includes(nr) ? l.filter((x) => x !== nr) : [...l, nr] };
    }),
    [scope, setRec],
  );
  return { follow, followList, toggle };
}

/**
 * Vaste kleurplek per gekozen rijder: wie blijft staan houdt zijn kleur, een nieuwe krijgt de minst gebruikte.
 * Boven `size` komen kleuren terug; `ring` geeft dan aan dat het de tweede (of latere) ronde is.
 */
export function useSlots(selected: number[], size: number) {
  const ref = useRef(new Map<number, number>());
  const key = selected.join(",");
  return useMemo(() => {
    const next = new Map<number, number>();
    for (const nr of selected) { const s = ref.current.get(nr); if (s != null) next.set(nr, s); }
    for (const nr of selected) {
      if (next.has(nr)) continue;
      const used = new Set(next.values());
      let i = 0; while (used.has(i)) i++;
      next.set(nr, i);
    }
    ref.current = next;
    return new Map([...next].map(([nr, i]) => [nr, { color: `var(--series-${(i % size) + 1})`, ring: i >= size }]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, size]);
}

/** Houdt het scherm aan tijdens het kijken (Screen Wake Lock API). */
export function useWakeLock() {
  const [on, setOn] = useState(false);
  const lock = useRef<WakeLockSentinel | null>(null);
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;

  const request = useCallback(async () => {
    try {
      lock.current = await navigator.wakeLock.request("screen");
      setOn(true);
      lock.current.addEventListener("release", () => setOn(false));
    } catch { setOn(false); }
  }, []);

  useEffect(() => {
    // Na terugkeren naar de tab opnieuw aanvragen
    const onVis = () => { if (document.visibilityState === "visible" && on && !lock.current) void request(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [on, request]);

  const toggle = async () => {
    if (lock.current) { await lock.current.release(); lock.current = null; setOn(false); }
    else await request();
  };
  return { supported, on, toggle };
}

export type Mode = "live" | "demo";
export type FeedStatus = "idle" | "connecting" | "live" | "fallback" | "error";

export interface TrackInfo { id: string; name: string | null; category: string | null; date: string | null }

export interface RaceModel {
  snapshots: RaceSnapshot[];
  current: RaceSnapshot | null;
  previous: RaceSnapshot | null;
  groups: RaceGroup[];
  teams: ReturnType<typeof deriveTeams>;
  history: Map<number, LapPoint[]>;
  sponsorOf: Map<number, string | null>;
  /** Achternaam, met voorletter als er naamgenoten meedoen */
  shortOf: Map<number, string>;
  groupOf: Map<number, RaceGroup>;
  /** Positiewinst t.o.v. de stand een kopronde eerder (positief = gestegen) */
  posDelta: Map<number, number>;
  /** Alleen bij vertraagde weergave: duur van de ronde waar een rijder nu in zit (die is dan al bekend) */
  ahead?: Map<number, number>;
}

export interface TvSync {
  /** Vertraging in seconden t.o.v. de werkelijke race (0 = uit) */
  delay: number;
  setDelay: (s: number) => void;
  /** Geschatte racetijd op dit moment, zonder vertraging */
  raceNow: () => number;
  /** Eerste passage per ronde, oplopend; `expected` = nog niet binnen, geschat uit het tempo */
  leaderPasses: { lap: number; time: number; expected?: boolean }[];
  /** Stelt de vertraging in: op kloktijd `wall` (s) kwam de kop op tv over de finish in ronde `lap` */
  match: (wall: number, lap: number) => void;
  /** Er is gesynct op een ronde waarvan de echte passage nog moet binnenkomen */
  pending: boolean;
  /** Seconden sinds de laatste ontvangen passage, in racetijd */
  behind: () => number;
}

/** Racetijd min kloktijd (s). De snelst binnengekomen stand van de laatste veertig geeft de beste schatting. */
function raceOffset(snapshots: RaceSnapshot[]) {
  let best = -Infinity;
  for (const s of snapshots.slice(-40)) {
    // Derde van boven: één foute tijd telt dan niet
    const t = s.standings.map((r) => r.time ?? 0).sort((a, b) => b - a)[Math.min(2, s.standings.length - 1)];
    if (t) best = Math.max(best, t - Date.parse(s.capturedAt) / 1000);
  }
  return Number.isFinite(best) ? best : null;
}

function mergeHistory(snapshots: RaceSnapshot[], passages: Passage[]) {
  const history = deriveLapHistory(snapshots);
  const index = new Map([...history].map(([nr, l]) => [nr, new Map(l.map((p) => [p.lap, p]))]));
  for (const p of passages) {
    const m = index.get(p.nr) ?? new Map<number, LapPoint>();
    index.set(p.nr, m);
    m.set(p.lap, { lap: p.lap, time: p.time, lapTime: p.lapTime, pos: p.pos });
  }
  return new Map([...index].map(([nr, m]) => [nr, [...m.values()].sort((a, b) => a.lap - b.lap)]));
}

/** De race zoals hij op racetijd `cutoff` was, opgebouwd uit de passages tot dan toe. */
function rewind(cur: RaceSnapshot, full: Map<number, LapPoint[]>, cutoff: number) {
  const history = new Map<number, LapPoint[]>();
  const ahead = new Map<number, number>();
  full.forEach((l, nr) => {
    const past = l.filter((p) => p.time != null && p.time <= cutoff);
    history.set(nr, past);
    const at = past.at(-1), next = at && l.find((p) => p.lap === at.lap + 1);
    if (at?.time != null && next?.time != null && next.time > at.time) ahead.set(nr, next.time - at.time);
  });
  const total = cur.race.lapsTotal;
  const rows = cur.standings.map((r) => {
    const p = history.get(r.nr)?.at(-1);
    return { ...r, laps: p?.lap ?? 0, time: p?.time ?? null, lastLap: p?.lapTime ?? null, gap: null, diffAhead: null, finished: !!total && !!p && p.lap >= total };
  }).sort((a, b) => b.laps - a.laps || (a.time ?? Infinity) - (b.time ?? Infinity));
  const lead = rows[0]?.laps ?? 0;
  const fast = cur.stats.fastestLap;
  const snapshot: RaceSnapshot = {
    ...cur,
    race: { ...cur.race, lapsToGo: total ? Math.max(0, total - lead) : cur.race.lapsToGo, duration: rows[0]?.time ?? null },
    stats: { ...cur.stats, avgLap: lead > 1 && rows[0].time ? rows[0].time / lead : cur.stats.avgLap, fastestLap: fast && (fast.lap ?? 0) <= lead ? fast : null },
    standings: rows.map((r, i) => ({ ...r, pos: i + 1, lapsDown: lead - r.laps })),
  };
  return { snapshot, history, ahead };
}

/**
 * Live-feed: rechtstreeks via DDP-websocket met livemarathon.schaatsen.nl.
 * Lukt dat niet binnen 10 s, dan valt hij terug op pollen van /api/race (Vercel Function).
 */
function useLiveFeed(track: string, enabled: boolean, pollMs: number) {
  const [status, setStatus] = useState<FeedStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<RaceSnapshot | null>(null);
  const [tracks, setTracks] = useState<TrackInfo[]>([]);

  useEffect(() => {
    setLive(null);
    if (!enabled) { setStatus("idle"); return; }
    // "Binnen" = er zijn echt documenten ontvangen; de server kan open zijn en toch niets sturen
    let data = false, done = false;
    let pending: number | null = null, shownSize = -1;
    let saved = 0, unsaved: RaceSnapshot | null = null, leader = -1;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setTimeout> | undefined;
    const ac = new AbortController();
    // Opslaan kost op een telefoon meer dan tekenen. Een rijder blijft minstens 20 s op dezelfde ronde, dus elke
    // 8 s (en vóór elke nieuwe kopronde) mist niets.
    const store = (s: RaceSnapshot) => { saved = performance.now(); unsaved = null; void saveLive(s).catch(() => {}); };
    const handle = (snap: RaceSnapshot) => {
      if (isPreviousRace(snap)) return;
      setLive(snap);
      const lap = snap.standings[0]?.laps ?? 0;
      if (unsaved && lap !== leader) store(unsaved);
      leader = lap;
      if (performance.now() - saved > 8000) store(snap); else unsaved = snap;
    };

    setStatus("connecting");
    setError(null);
    const client = new DdpClient({
      track,
      url: import.meta.env.VITE_LM_WS_URL || undefined,
      onStatus: (st, detail) => {
        if (st === "closed" && data) { data = false; setStatus("connecting"); waitForData(); }
        if (st === "error" && detail) setError(detail);
      },
      onChange: (cols) => {
        if (!cols.get("tracks")?.size && !cols.get("stand")?.size) return;
        data = true;
        clearTimeout(poll);
        setStatus("live");
        setError(null);
        // Kort bundelen, maar niet wachten tot het stil is: als een peloton passeert komt er seconden lang
        // elke tiende iets binnen. Alleen zolang de stand nog wordt opgebouwd (rijders erbij) langer wachten.
        const size = cols.get("stand")?.size ?? 0;
        const t = performance.now();
        pending ??= t;
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          pending = null;
          shownSize = size;
          setTracks(toTracks(cols));
          const snap = toSnapshot(cols, track);
          if (snap) handle(snap);
        }, Math.max(0, Math.min(250, pending + (size === shownSize ? 600 : 3000) - t)));
      },
    }).start();

    // Blijft data uit, dan via de server proberen, terwijl de websocket op de achtergrond blijft herproberen
    function waitForData() {
      clearTimeout(poll);
      poll = setTimeout(tick, 15_000);
    }
    async function tick() {
      if (data || done) return;
      let ok = false;
      try {
        const snap = await fetchLive(track, ac.signal);
        ok = true;
        if (!data && !done) { handle(snap); setStatus("fallback"); setError(null); }
      } catch (e) {
        if (!data && !done) { setStatus("error"); setError((e as Error).message); }
      }
      if (!data && !done) poll = setTimeout(tick, ok ? pollMs : 45_000);
    }
    waitForData();
    const watchdog = setInterval(() => { if (!data) client.restart(); }, 90_000);

    return () => { done = true; if (unsaved) store(unsaved); client.stop(); clearTimeout(debounce); clearTimeout(poll); clearInterval(watchdog); ac.abort(); };
  }, [track, enabled, pollMs]);

  return { status, error, live, tracks };
}

/**
 * Server-opname (Supabase) van de laatste wedstrijd op deze baan. Bij openen geladen, en elke minuut
 * opnieuw zolang de live-feed loopt, zodat gemiste ronden (bv. van vóór het openen) worden aangevuld.
 */
// Hapert de livebron, dan is de opname de beste bron: die dan vaker ophalen
function useServerRace(track: string, enabled: boolean, live: boolean, updated?: string) {
  const fresh = useRef<() => boolean>(() => false);
  // Live, en minder dan 10 s geleden nog iets ontvangen
  fresh.current = () => live && !!updated && Date.now() - Date.parse(updated) < 10_000;
  const [data, setData] = useState<ServerRace | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "none" | "error">("idle");
  useEffect(() => {
    setData(null);
    if (!enabled) { setStatus("idle"); return; }
    const ac = new AbortController();
    const load = () =>
      fetchServerRace(track, ac.signal).then(
        (d) => { setData(d); setStatus(d ? "ok" : "none"); },
        (e: Error) => { if (e.name !== "AbortError") setStatus((x) => (x === "ok" ? x : "error")); },
      );
    setStatus("loading");
    void load();
    let n = 0;
    const t = setInterval(() => { if (!document.hidden && (!fresh.current() || ++n % 12 === 0)) void load(); }, 5_000);
    return () => { ac.abort(); clearInterval(t); };
  }, [track, enabled]);
  return { data, status };
}

export function useRace(track: string, mode: Mode, pollMs: number) {
  const feed = useLiveFeed(track, mode === "live", pollMs);
  const server = useServerRace(track, mode === "live", (feed.status === "live" || feed.status === "fallback") && !!feed.live, feed.live?.capturedAt);

  const stored = useLiveQuery(
    async () => {
      try { return await db.snapshots.where("track").equals(track).sortBy("capturedAt"); }
      catch { return []; } // IndexedDB niet beschikbaar (bv. privévenster/iframe)
    },
    [track],
    [],
  );

  const snapshots: RaceSnapshot[] = useMemo(() => {
    if (mode === "demo") return track === "Breda" ? BREDA_DEMO : [];
    // Standen van vóór de ondersteuning van letternummers (NaN) zijn onbruikbaar
    const all = (stored ?? []).map((s) => s.data).filter((s) => s.standings.every((r) => Number.isFinite(r.nr)));
    if (server.data) all.push(server.data.snapshot);
    if (feed.live) all.push(feed.live);
    all.sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
    if (!all.length) return [];
    // Alleen de meest recente wedstrijd op deze baan
    const key = raceKey(all[all.length - 1].race);
    const start = server.data && raceKey(server.data.snapshot.race) === key ? server.data.startsAt : undefined;
    return all.filter((s) => raceKey(s.race) === key && !isPreviousRace(s, s.race.startsAt ?? start));
  }, [mode, stored, track, feed.live, server.data]);

  const key = snapshots.length ? raceKey(snapshots[snapshots.length - 1].race) : "";
  const passages = useLiveQuery(
    async () => {
      if (!key || mode === "demo") return [];
      try { return await db.passages.where({ raceKey: key }).toArray(); } catch { return []; }
    },
    [key, mode],
    [],
  );

  const history = useMemo(() => {
    // Lokale passages hebben voorrang; server vult aan wat dit scherm niet zelf zag
    const serverPassages = server.data && raceKey(server.data.snapshot.race) === key ? server.data.passages : [];
    return mergeHistory(snapshots, [...serverPassages, ...(passages ?? [])]);
  }, [snapshots, passages, server.data, key]);

  // Vertraagde weergave, gelijk met tv of stream
  const [delay, setDelay] = useStored("sd-tv-delay", 0);
  const offset = useMemo(() => raceOffset(snapshots), [snapshots]);
  const active = mode === "live" && delay > 0 && offset != null;
  const times = useMemo(() => active ? [...history.values()].flatMap((l) => l.flatMap((p) => p.time ?? [])).sort((a, b) => a - b) : [], [active, history]);
  const [, tick] = useState(0);
  // Alleen opnieuw rekenen als er in de vertraagde race iemand over de finish komt
  const upTo = () => {
    const t = Date.now() / 1000 + (offset ?? 0) - delay;
    let lo = 0, hi = times.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m + 1; else hi = m; }
    return lo;
  };
  const passed = active ? upTo() : 0;
  const check = useRef(() => {});
  check.current = () => { if (upTo() !== passed) tick((x) => x + 1); };
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => check.current(), 250);
    return () => clearInterval(t);
  }, [active]);
  const cutoff = active ? times[passed - 1] ?? 0 : undefined;

  const model = useMemo(() => buildModel(snapshots, [], cutoff, history), [snapshots, history, cutoff]);
  const leaderPasses = useMemo(() => {
    const byLap = new Map<number, number[]>();
    history.forEach((l) => l.forEach((p) => { if (p.time != null) byLap.set(p.lap, [...(byLap.get(p.lap) ?? []), p.time]); }));
    return [...byLap].sort((a, b) => a[0] - b[0]).map(([lap, ts]) => {
      ts.sort((a, b) => a - b);
      // Eén tijd ver voor alle andere is vrijwel altijd een telfout
      return { lap, time: ts.length > 5 && ts[1] - ts[0] > 20 ? ts[1] : ts[0] };
    });
  }, [history]);
  const setRounded = (s: number) => setDelay(Math.round(Math.min(300, Math.max(0, s)) * 2) / 2);
  // Bij een storing loopt de bron achter op tv. Koppel dan aan de verwachte passage en zet hem recht zodra de echte er is.
  const [waiting, setWaiting] = useState<{ wall: number; lap: number; key: string } | null>(null);
  useEffect(() => {
    if (!waiting || offset == null) return;
    if (waiting.key !== key) { setWaiting(null); return; }
    // Na een storing ontbreekt die ronde soms; dan de tijd ertussenin nemen
    const i = leaderPasses.findIndex((p) => p.lap >= waiting.lap), next = leaderPasses[i], before = leaderPasses[i - 1];
    if (!next) return;
    const time = next.lap === waiting.lap || !before ? next.time
      : before.time + ((next.time - before.time) * (waiting.lap - before.lap)) / (next.lap - before.lap);
    setRounded(waiting.wall + offset - time);
    setWaiting(null);
  });
  const lastPass = leaderPasses.at(-1);
  const withExpected = (): TvSync["leaderPasses"] => {
    if (!lastPass || offset == null) return leaderPasses;
    const recent = leaderPasses.slice(-9);
    const steps = recent.slice(1).flatMap((p, i) => (p.lap === recent[i].lap + 1 ? [p.time - recent[i].time] : [])).sort((a, b) => a - b);
    const pace = steps[steps.length >> 1] ?? model.current?.stats.avgLap ?? 30;
    const total = model.current?.race.lapsTotal ?? Infinity, now = Date.now() / 1000 + offset;
    const extra: TvSync["leaderPasses"] = [];
    for (let k = 1; k <= 12 && lastPass.lap + k <= total && lastPass.time + k * pace <= now; k++) extra.push({ lap: lastPass.lap + k, time: lastPass.time + k * pace, expected: true });
    return [...leaderPasses, ...extra];
  };
  const sync: TvSync | null = offset == null ? null : {
    delay, setDelay: (s) => { setWaiting(null); setRounded(s); }, pending: !!waiting,
    raceNow: () => Date.now() / 1000 + offset,
    behind: () => (lastPass ? Date.now() / 1000 + offset - lastPass.time : 0),
    leaderPasses: withExpected(),
    match: (wall, lap) => {
      const p = withExpected().find((x) => x.lap === lap);
      if (!p) return;
      setRounded(wall + offset - p.time);
      setWaiting(p.expected ? { wall, lap, key } : null);
    },
  };
  // Afgelopen: de winnaar is ruim een minuut binnen (in de race zoals hij getoond wordt, dus met tv-vertraging mee)
  const first = model.current?.standings[0], laps = model.current?.race.lapsTotal;
  const ended = mode === "live" && !!first && !!laps && first.laps >= laps && first.time != null
    && Date.now() / 1000 + (offset ?? 0) - (active ? delay : 0) - first.time > 75;
  return { ...model, feed, server, sync, ended };
}

/**
 * De laatste stand, maar nooit met minder ronden dan al gezien. Bij een storing stuurt de bron soms een
 * half gevulde of leeggemaakte stand; per rijder geldt dan de verste bekende passage. In de eerste vijf
 * minuten niet: dan kan het een echte herstart zijn.
 */
function completeStand(list: RaceSnapshot[], history: Map<number, LapPoint[]>): RaceSnapshot | null {
  const last = list.at(-1);
  if (!last) return null;
  const top = (s: RaceSnapshot) => Math.max(0, ...s.standings.map((r) => r.laps));
  const far = Math.max(...list.map(top));
  const most = Math.max(...list.map((s) => s.standings.length));
  if (last.standings.length >= most && top(last) >= far - 1 && last.standings.every((r) => r.laps >= (history.get(r.nr)?.at(-1)?.lap ?? 0))) return last;
  if (far < 10) return last;
  const best = new Map<number, RaceSnapshot["standings"][number]>();
  for (const s of list) for (const r of s.standings) if (r.laps >= (best.get(r.nr)?.laps ?? -1)) best.set(r.nr, r);
  const standings = [...best.values()].map((r) => {
    const p = history.get(r.nr)?.at(-1);
    return p && p.lap > r.laps ? { ...r, laps: p.lap, time: p.time, lastLap: p.lapTime } : r;
  });
  const lead = Math.max(...standings.map((r) => r.laps));
  const src = [...list].reverse().find((s) => top(s) === far) ?? last;
  const { lapsTotal, lapsToGo } = src.race;
  return {
    ...src,
    race: { ...src.race, lapsToGo: lapsTotal ? Math.min(lapsToGo ?? lapsTotal, Math.max(0, lapsTotal - lead)) : lapsToGo },
    standings: standings
      .sort((a, b) => b.laps - a.laps || (a.time ?? Infinity) - (b.time ?? Infinity))
      .map((r, i) => ({ ...r, pos: i + 1, lapsDown: lead - r.laps })),
  };
}

/** Ontbreekt de wedstrijdkop (ronden te gaan, duur), dan aanvullen uit een eerdere stand en de ronde van de leider. */
function fillRace(cur: RaceSnapshot | null, list: RaceSnapshot[]): RaceSnapshot | null {
  if (!cur || (cur.race.lapsToGo != null && cur.race.lapsTotal != null)) return cur;
  const known = [...list].reverse().find((s) => s.race.lapsTotal != null);
  if (!known) return cur;
  const total = known.race.lapsTotal!;
  const lead = Math.max(0, ...cur.standings.map((r) => r.laps));
  return { ...cur, race: { ...known.race, ...Object.fromEntries(Object.entries(cur.race).filter(([, v]) => v != null && v !== "")), lapsTotal: total, lapsToGo: cur.race.lapsToGo ?? Math.max(0, total - lead), duration: cur.race.duration ?? cur.standings.find((r) => r.laps === lead)?.time ?? null } as RaceSnapshot["race"] };
}

export function buildModel(snapshots: RaceSnapshot[], passages: Passage[], cutoff?: number, merged?: Map<number, LapPoint[]>): RaceModel {
  // Rondehistorie: uit snapshots, aangevuld met live vastgelegde passages
  let history = merged ?? mergeHistory(snapshots, passages);

  // Snapshots met alleen rijders (geplakte Rijders-tab) tellen niet als stand.
  // Achterstanden worden gecorrigeerd (zie correctGaps): de bron telt rijders die nog niet
  // gepasseerd zijn als een ronde achter.
  const fix = (s: RaceSnapshot): RaceSnapshot => ({ ...s, standings: correctGaps(s.standings, history) });
  // Standen die bij een storing zijn leeggemaakt (terug naar ronde 0 midden in de race) tellen niet mee
  const withStand: RaceSnapshot[] = [];
  let far = 0;
  for (const s of snapshots) {
    if (!s.standings.length) continue;
    const top = Math.max(0, ...s.standings.map((r) => r.laps));
    if (far >= 10 && top < far - 1) continue;
    far = Math.max(far, top);
    withStand.push(s);
  }
  let rawCurrent = fillRace(completeStand(withStand, history), withStand);
  let ahead: RaceModel["ahead"];
  if (rawCurrent && cutoff != null) {
    const r = rewind(rawCurrent, history, cutoff);
    rawCurrent = r.snapshot; history = r.history; ahead = r.ahead;
  }
  // De bron verhoogt het totaal na de finish soms met één ronde; wie het oude totaal heeft gereden, is klaar
  if (rawCurrent?.race.lapsTotal) {
    const count = new Map<number, number>();
    for (const s of withStand) if (s.race.lapsTotal) count.set(s.race.lapsTotal, (count.get(s.race.lapsTotal) ?? 0) + 1);
    const usual = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const top = Math.max(0, ...rawCurrent.standings.map((r) => r.laps));
    if (usual && rawCurrent.race.lapsTotal === usual + 1 && top === usual) rawCurrent = { ...rawCurrent, race: { ...rawCurrent.race, lapsTotal: usual, lapsToGo: 0 } };
  }
  const current = rawCurrent ? fix(rawCurrent) : null;
  const leaderLaps = current?.standings.reduce((mx, s) => Math.max(mx, s.laps), 0) ?? 0;
  // Vergelijk met de laatste stand van een eerdere kopronde, niet met de vorige (deel)update
  const most = Math.max(0, ...withStand.map((s) => s.standings.length));
  const prevRaw = [...withStand].reverse().find((s) => s.standings.length >= most && Math.max(0, ...s.standings.map((r) => r.laps)) < leaderLaps);
  const previous = prevRaw ? fix(prevRaw) : null;

  const allRiders = snapshots.flatMap((s) => s.riders);
  const sponsorOf = new Map(allRiders.map((r) => [r.nr, r.sponsor]));
  const riders = [...new Map(allRiders.map((r) => [r.nr, r])).values()];
  const groups = current ? groupsOnIce(current.standings, history) : [];
  const groupOf = new Map<number, RaceGroup>();
  groups.forEach((g) => { g.members.forEach((m) => groupOf.set(m.nr, g)); g.guests?.forEach((x) => groupOf.set(x.rider.nr, g)); });
  // Plaatswisselingen per volledige ronde: de laatste ronde die (bijna) iedereen in koers gereden heeft,
  // tegenover de ronde ervoor. Midden in een ronde is de volgorde een mix van oude en nieuwe passages.
  const posDelta = new Map<number, number>();
  const racing = current?.standings.filter((s) => !isOut(s, current.standings[0])) ?? [];
  const timesAt = (lap: number) => racing.flatMap((s) => {
    const t = history.get(s.nr)?.find((p) => p.lap === lap)?.time;
    return t != null ? [{ nr: s.nr, t }] : [];
  }).sort((a, b) => a.t - b.t);
  for (let lap = leaderLaps; lap > 1 && lap > leaderLaps - 5; lap--) {
    const now = timesAt(lap), before = timesAt(lap - 1);
    if (now.length < racing.length * 0.9 || before.length < racing.length * 0.9) continue;
    const old = new Map(before.map((x, i) => [x.nr, i]));
    now.forEach((x, i) => { const o = old.get(x.nr); if (o != null) posDelta.set(x.nr, o - i); });
    break;
  }

  return {
    ahead, snapshots, current, previous, groups, groupOf, shortOf: shortNames(current?.standings ?? []), sponsorOf, posDelta, history,
    teams: current ? deriveTeams(current.standings, riders, groups) : [],
  };
}
