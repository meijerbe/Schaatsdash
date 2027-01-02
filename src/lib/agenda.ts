import { useEffect, useMemo, useState } from "react";
import { listEvents, TAG_LABEL, type IsuEvent, type Src } from "./isu";
import { fetchTracks } from "./livemarathon";
import { fetchRecordedTracks } from "./server";

export interface Item {
  key: string;
  kind: "marathon" | Src;
  start: Date;
  end: Date;
  /** laatste wedstrijddag, om te tonen */ last: Date;
  title: string;
  where: string;
  tags: string[];
  href: string;
}

type Tracks = Awaited<ReturnType<typeof fetchTracks>>;

async function loadTracks(): Promise<Tracks> {
  // Rechtstreeks via websocket; anders via de API-route
  try {
    return await fetchTracks(6000, import.meta.env.VITE_LM_WS_URL || undefined);
  } catch {
    const r = await fetch("/api/race?tracks=1");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
}

export const DAY = 86_400_000;


// Zijbalk en kalender delen één opvraging; na tien minuten opnieuw
let shared: { at: number; isu: Promise<IsuEvent[]>; knsb: Promise<IsuEvent[]>; tracks: Promise<Tracks> } | null = null;
function load() {
  if (!shared || Date.now() - shared.at > 600_000) shared = { at: Date.now(), isu: listEvents("isu"), knsb: listEvents("knsb"), tracks: loadTracks() };
  return shared;
}

/** Alle wedstrijden uit de drie bronnen, verdeeld in nu bezig, komend en geweest. */
export function useAgenda() {
  const [isu, setIsu] = useState<IsuEvent[] | null>(null);
  const [knsb, setKnsb] = useState<IsuEvent[] | null>(null);
  const [tracks, setTracks] = useState<Tracks | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [sourceDown, setSourceDown] = useState(false);
  useEffect(() => {
    let on = true;
    const fail = (src: string) => (e: Error) => { shared = null; if (on) setErrors((x) => [...x, `${src}: ${e.message}`]); };
    const l = load();
    l.isu.then((x) => on && setIsu(x), fail("ISU"));
    l.knsb.then((x) => on && setKnsb(x), fail("KNSB"));
    // Meteen onze eigen opname tonen; de livelijst vervangt die zodra hij er is, en blijft het anders proberen
    fetchRecordedTracks().then((x) => on && setTracks((t) => t ?? x), () => {});
    let again: ReturnType<typeof setTimeout> | undefined;
    const marathons = (p: Promise<Tracks>) => p.then(
      (x) => { if (on) { setTracks(x); setSourceDown(false); } },
      () => { if (!on) return; setSourceDown(true); again = setTimeout(() => { const t = loadTracks(); if (shared) shared.tracks = t; marathons(t); }, 30_000); },
    );
    marathons(l.tracks);
    return () => { on = false; clearTimeout(again); };
  }, []);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const [src, e] of [...(isu ?? []).map((e) => ["isu", e] as const), ...(knsb ?? []).map((e) => ["knsb", e] as const)]) {
      if (e.isCancelled) continue;
      out.push({
        key: `${src}-${e.isuId}`, kind: src, start: new Date(e.start), end: new Date(new Date(e.end).getTime() + DAY - 1), last: new Date(e.end),
        title: e.name, where: `${e.track.city} (${e.track.country})`,
        tags: e.tags.filter((t) => TAG_LABEL[t] && t !== "senior").map((t) => TAG_LABEL[t]),
        href: `/${src}/${e.isuId}`,
      });
    }
    for (const t of tracks ?? []) {
      if (!t.date) continue;
      const d = new Date(t.date);
      out.push({
        key: `lm-${t.id}`, kind: "marathon", start: d, end: new Date(d.getTime() + 3 * 3600_000), last: d,
        title: t.name ?? t.id, where: t.id, tags: t.category ? [t.category] : [], href: `/${encodeURIComponent(t.id)}`,
      });
    }
    return out.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [isu, knsb, tracks]);

  const now = Date.now();
  return {
    errors, sourceDown,
    loading: !isu && !knsb && !tracks && errors.length < 2, loadingMarathons: !tracks && !sourceDown,
    live: items.filter((i) => i.start.getTime() <= now && i.end.getTime() >= now),
    upcoming: items.filter((i) => i.start.getTime() > now),
    recent: items.filter((i) => i.end.getTime() < now && i.end.getTime() > now - 14 * DAY).reverse(),
  };
}

/** "OK NK Sprint 2027" → "NK Sprint": kort genoeg voor de navigatie */
export const brief = (t: string) => t.replace(/^(OK|ISU)\s+/, "").replace(/\bSpeed Skating\s+/i, "").replace(/\s+20\d\d(\/\d+)?$/, "");
