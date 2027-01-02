import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, saveLive, type Passage } from "./db";
import { fetchLive } from "./source";
import { fetchServerRace, type ServerRace } from "./server";
import { DdpClient, toSnapshot, toTracks } from "./livemarathon";
import { correctGaps, deriveGroups, deriveLapHistory, deriveTeams, type LapPoint, type RaceGroup } from "./derive";
import { shortNames } from "./format";
import { raceKey, type RaceSnapshot } from "./schema";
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
    let ready = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const ac = new AbortController();
    const handle = (snap: RaceSnapshot) => { setLive(snap); void saveLive(snap).catch(() => {}); };

    setStatus("connecting");
    setError(null);
    const client = new DdpClient({
      track,
      url: import.meta.env.VITE_LM_WS_URL || undefined,
      onStatus: (st, detail) => {
        if (st === "ready") { ready = true; setStatus("live"); setError(null); }
        if (st === "closed" && ready) setStatus("connecting");
        if (st === "error" && detail) setError(detail);
      },
      onChange: (cols) => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          setTracks(toTracks(cols));
          const snap = toSnapshot(cols, track);
          if (snap) handle(snap);
        }, 300);
      },
    }).start();

    const fallback = setTimeout(() => {
      if (ready) return;
      client.stop();
      setStatus("fallback");
      const tick = () =>
        fetchLive(track, ac.signal).then(handle, (e: Error) => { if (e.name !== "AbortError") { setStatus("error"); setError(e.message); } });
      tick();
      poll = setInterval(tick, pollMs);
    }, 10_000);

    return () => { client.stop(); clearTimeout(debounce); clearTimeout(fallback); clearInterval(poll); ac.abort(); };
  }, [track, enabled, pollMs]);

  return { status, error, live, tracks };
}

/**
 * Server-opname (Supabase) van de laatste wedstrijd op deze baan. Bij openen geladen, en elke minuut
 * opnieuw zolang de live-feed loopt, zodat gemiste ronden (bv. van vóór het openen) worden aangevuld.
 */
function useServerRace(track: string, enabled: boolean, refresh: boolean) {
  const [data, setData] = useState<ServerRace | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "none" | "error">("idle");
  useEffect(() => {
    setData(null);
    if (!enabled) { setStatus("idle"); return; }
    const ac = new AbortController();
    const load = () =>
      fetchServerRace(track, ac.signal).then(
        (d) => { setData(d); setStatus(d ? "ok" : "none"); },
        (e: Error) => { if (e.name !== "AbortError") setStatus("error"); },
      );
    setStatus("loading");
    void load();
    const t = refresh ? setInterval(load, 60_000) : undefined;
    return () => { ac.abort(); clearInterval(t); };
  }, [track, enabled, refresh]);
  return { data, status };
}

export function useRace(track: string, mode: Mode, pollMs: number) {
  const feed = useLiveFeed(track, mode === "live", pollMs);
  const server = useServerRace(track, mode === "live", feed.status === "live" || feed.status === "fallback");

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
    all.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    if (feed.live) all.push(feed.live);
    if (!all.length) return [];
    // Alleen de meest recente wedstrijd op deze baan
    const key = raceKey(all[all.length - 1].race);
    return all.filter((s) => raceKey(s.race) === key);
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

  const model = useMemo<RaceModel>(() => {
    // Lokale passages hebben voorrang; server vult aan wat dit scherm niet zelf zag
    const serverPassages = server.data && raceKey(server.data.snapshot.race) === key ? server.data.passages : [];
    return buildModel(snapshots, [...serverPassages, ...(passages ?? [])]);
  }, [snapshots, passages, server.data, key]);
  return { ...model, feed, server };
}

export function buildModel(snapshots: RaceSnapshot[], passages: Passage[]): RaceModel {
  // Rondehistorie: uit snapshots, aangevuld met live vastgelegde passages
  const history = deriveLapHistory(snapshots);
  for (const p of passages) {
    const list = history.get(p.nr) ?? [];
    const i = list.findIndex((x) => x.lap === p.lap);
    const pt = { lap: p.lap, time: p.time, lapTime: p.lapTime, pos: p.pos };
    if (i >= 0) list[i] = pt; else list.push(pt);
    history.set(p.nr, list);
  }
  history.forEach((l) => l.sort((a, b) => a.lap - b.lap));

  // Snapshots met alleen rijders (geplakte Rijders-tab) tellen niet als stand.
  // Achterstanden worden gecorrigeerd (zie correctGaps): de bron telt rijders die nog niet
  // gepasseerd zijn als een ronde achter.
  const fix = (s: RaceSnapshot): RaceSnapshot => ({ ...s, standings: correctGaps(s.standings, history) });
  const withStand = snapshots.filter((s) => s.standings.length);
  const rawCurrent = withStand.at(-1) ?? null;
  const current = rawCurrent ? fix(rawCurrent) : null;
  const leaderLaps = current?.standings.reduce((mx, s) => Math.max(mx, s.laps), 0) ?? 0;
  // Vergelijk met de laatste stand van een eerdere kopronde, niet met de vorige (deel)update
  const prevRaw = [...withStand].reverse().find((s) => Math.max(0, ...s.standings.map((r) => r.laps)) < leaderLaps);
  const previous = prevRaw ? fix(prevRaw) : null;

  const allRiders = snapshots.flatMap((s) => s.riders);
  const sponsorOf = new Map(allRiders.map((r) => [r.nr, r.sponsor]));
  const riders = [...new Map(allRiders.map((r) => [r.nr, r])).values()];
  const groups = current ? deriveGroups(current.standings) : [];
  const groupOf = new Map<number, RaceGroup>();
  groups.forEach((g) => g.members.forEach((m) => groupOf.set(m.nr, g)));
  const prevPos = new Map(previous?.standings.map((s) => [s.nr, s.pos]) ?? []);
  const posDelta = new Map<number, number>();
  current?.standings.forEach((s) => {
    const p = prevPos.get(s.nr);
    if (p != null) posDelta.set(s.nr, p - s.pos);
  });

  return {
    snapshots, current, previous, groups, groupOf, shortOf: shortNames(current?.standings ?? []), sponsorOf, posDelta, history,
    teams: current ? deriveTeams(current.standings, riders, groups) : [],
  };
}
