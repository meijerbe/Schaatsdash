import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Radio } from "lucide-react";
import {
  getPersonalBests, getResults, listChampionships, listCompetitions, listEvents, massStartToModel, SRC,
  type IsuCompetition, type IsuEvent, type IsuResult, type Src,
} from "@/lib/isu";
import { buildModel, useScopedFollow } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { Button, Card, Pill, Tabs } from "./ui";
import { LiveView } from "./LiveView";
import { StandView } from "./StandView";
import { ChampionshipView } from "./ChampionshipView";
import { RinkAltitude } from "@/lib/prpace";

const AnalyseView = lazy(() => import("./AnalyseView").then((m) => ({ default: m.AnalyseView })));

const IndividualView = lazy(() => import("./IndividualView").then((m) => ({ default: m.IndividualView })));

/** Haalt data op en ververst elke `ms` zolang `live` waar is. */
function usePoll<T>(fn: (s: AbortSignal) => Promise<T>, deps: unknown[], live: boolean, ms = 5000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<number>(0);
  useEffect(() => {
    const ac = new AbortController();
    let t: ReturnType<typeof setInterval> | undefined;
    setData(null); // geen verouderde data tonen bij wisselen van onderdeel
    const run = () =>
      fn(ac.signal).then((d) => { setData(d); setError(null); setAt(Date.now()); }, (e: Error) => { if (e.name !== "AbortError") setError(e.message); });
    run();
    if (live) t = setInterval(run, ms);
    return () => { ac.abort(); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, live]);
  return { data, error, at };
}

const catLabel = (c: string) => (c === "M" ? "Mannen" : c === "F" ? "Vrouwen" : c);
const typeLabel: Record<string, string> = { ID: "Afstand", MS: "Massastart", TS: "Teamsprint", TP: "Ploegenachtervolging" };

const champLabel = (type: string, cat: string) => `${type === "sprint" ? "Sprint" : type === "allround" ? "Allround" : type} ${catLabel(cat).toLowerCase()}`;

/** Programma van een ISU-evenement, per dag. */
export function IsuEventView({ src, eventId, go }: { src: Src; eventId: string; go: (hash: string) => void }) {
  const events = usePoll((s) => listEvents(src, s), [src], false);
  const ev = events.data?.find((e) => e.isuId === eventId);
  const comps = usePoll((s) => listCompetitions(src, eventId, s), [src, eventId], true, 15_000);
  const champs = usePoll((s) => listChampionships(src, eventId, s), [src, eventId], true, 300_000);
  const [tab, setTab] = useState<string | null>(null);
  const chs = [...(champs.data ?? [])].sort((a, b) => a.order - b.order);
  // Standaard het klassement dat nu bezig is, anders het eerste
  const liveNrs = new Set((comps.data ?? []).filter((c) => c.isLive).map((c) => c.scheduleNumber));
  const active = tab ?? chs.find((c) => c.stages.some((s) => liveNrs.has(Number(s.competition.match(/competitions\/(\d+)/)?.[1]))))?.identifier ?? chs[0]?.identifier ?? "programma";
  const ch = chs.find((c) => c.identifier === active);

  const byDay = useMemo(() => {
    const m = new Map<string, IsuCompetition[]>();
    for (const c of comps.data ?? []) {
      const d = new Date(c.start).toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" });
      m.set(d, [...(m.get(d) ?? []), c]);
    }
    return [...m];
  }, [comps.data]);

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <Button onClick={() => go("/kalender")}><ArrowLeft className="size-4" />Kalender</Button>
      </div>
      <div>
        <h1 className="text-2xl font-bold">{ev?.name ?? eventId}</h1>
        {ev && <p className="text-ink-2">{ev.track.name}, {ev.track.city} ({ev.track.country}) · {new Date(ev.start).toLocaleDateString("nl-NL")} – {new Date(ev.end).toLocaleDateString("nl-NL")}</p>}
      </div>
      {comps.error && <Card className="text-sm text-bad">Programma ophalen mislukt: {comps.error}</Card>}
      {!comps.data && !comps.error && <Card>Programma laden…</Card>}
      {comps.data?.length === 0 && (
        <Card className="text-sm text-ink-2">
          Nog geen programma gepubliceerd. {SRC[src].label} zet dat meestal pas kort voor het toernooi online; deze pagina vult zich dan vanzelf,
          met bij een allround- of sprinttoernooi ook het live klassement.
        </Card>
      )}
      {chs.length > 0 && (
        <div className="overflow-x-auto">
          <Tabs value={active} onChange={setTab} items={[...chs.map((c) => ({ value: c.identifier, label: champLabel(c.type, c.category) })), { value: "programma", label: "Programma" }]} />
        </div>
      )}
      {ch && comps.data && (
        <RinkAltitude.Provider value={ev?.track.altitude ?? null}>
          <ChampionshipView key={ch.identifier} src={src} eventId={eventId} ch={ch} comps={comps.data} go={go} />
        </RinkAltitude.Provider>
      )}
      {!ch && byDay.map(([day, list]) => (
        <Card key={day}>
          <h2 className="mb-2 text-sm font-semibold capitalize text-ink-2">{day}</h2>
          <ul className="grid gap-1">
            {list.map((c) => {
              const done = c.isOfficial && !c.isLive;
              return (
                <li key={c.scheduleNumber}>
                  <button
                    onClick={() => go(`/${src}/${eventId}/${c.scheduleNumber}`)}
                    className={cn("grid w-full grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2", c.isLive && "bg-good/10")}
                  >
                    <span className="tabular text-sm text-ink-2">{new Date(c.start).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{c.title}</span>
                      <span className="block text-xs text-ink-2">{typeLabel[c.type] ?? c.type} · {catLabel(c.category)}{c.division === "B" ? " · B-divisie" : ""}</span>
                    </span>
                    {c.isLive ? <Pill tone="live">Live</Pill> : done ? <Pill>Uitslag</Pill> : <span className="text-xs text-ink-2">gepland</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      <p className="text-xs text-ink-2">Bron: {SRC[src].credit}. Tijden in je lokale tijdzone.</p>
    </div>
  );
}

type View = "live" | "analyse" | "stand";

/** Eén ISU-onderdeel: massastart → volledig dashboard; afstand → uitslag + rondeanalyse. */
export function IsuCompetitionView({ src, eventId, nr, go }: { src: Src; eventId: string; nr: number; go: (hash: string) => void }) {
  const events = usePoll((s) => listEvents(src, s), [src], false);
  const comps = usePoll((s) => listCompetitions(src, eventId, s), [src, eventId], true, 15_000);
  const ev = events.data?.find((e) => e.isuId === eventId) ?? null;
  const comp = comps.data?.find((c) => c.scheduleNumber === nr) ?? null;
  const live = !!comp?.isLive;
  const res = usePoll((s) => getResults(src, eventId, nr, s), [src, eventId, nr], live, 3000);
  const pbs = usePoll((s) => getPersonalBests(src, eventId, nr, s), [src, eventId, nr], false);
  const { follow, followList, toggle: onToggleFollow } = useScopedFollow(`${src}:${eventId}:${comp?.category ?? ""}`);
  const [view, setView] = useState<View>("live");

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => go(`/${src}/${eventId}`)}><ArrowLeft className="size-4" />Toernooi</Button>
        {live ? <Pill tone="live">Live · ververst elke 3 s</Pill> : comp?.isOfficial ? <Pill>Officiële uitslag</Pill> : null}
      </div>
      <div>
        <h1 className="text-2xl font-bold">{comp?.title ?? "…"}</h1>
        {ev && <p className="text-ink-2">{ev.name} · {ev.track.city}</p>}
      </div>
      {res.error && <Card className="text-sm text-bad">Uitslag ophalen mislukt: {res.error}</Card>}
      {comp && res.data && (res.data.length === 0 ? (
        <Card className="text-sm text-ink-2"><Radio className="mr-1 inline size-4" />Nog geen deelnemers of tijden. {live ? "Wacht op de start…" : ""}</Card>
      ) : comp.type === "MS" && ev ? (
        <MassStart ev={ev} comp={comp} results={res.data} live={live} view={view} setView={setView} follow={follow} followList={followList} onToggleFollow={onToggleFollow} />
      ) : (
        <Suspense fallback={<Card>Laden…</Card>}><IndividualView comp={comp} results={res.data} pbs={pbs.data} follow={follow} onToggleFollow={onToggleFollow} /></Suspense>
      ))}
      <p className="text-xs text-ink-2">Bron: {SRC[src].credit}.</p>
    </div>
  );
}

function MassStart({ ev, comp, results, live, view, setView, follow, followList, onToggleFollow }: {
  ev: IsuEvent; comp: IsuCompetition; results: IsuResult[]; live: boolean; view: View; setView: (v: View) => void;
  follow: Set<number>; followList: number[]; onToggleFollow: (nr: number) => void;
}) {
  const m = useMemo(() => {
    const { snapshot, passages } = massStartToModel(ev, comp, results);
    const model = buildModel([snapshot], passages);
    // Bij een eliminatierace zijn achterblijvers uitgeschakeld, niet "gelost"
    if (comp.distance.identifier.includes("ELIM")) {
      for (const g of model.groups) if (g.kind === "gelost") g.label = g.label.replace("Gelost", "Uitgeschakeld");
    }
    return model;
  }, [ev, comp, results]);
  return (
    <>
      <Tabs<View> value={view} onChange={setView} items={[{ value: "live", label: "Live" }, { value: "analyse", label: "Analyse" }, { value: "stand", label: "Stand" }]} />
      {view === "live" ? <LiveView m={m} follow={follow} onToggleFollow={onToggleFollow} live={live} />
        : view === "analyse" ? <Suspense fallback={<Card>Grafieken laden…</Card>}><AnalyseView m={m} followList={followList} teamLabel="Land" /></Suspense>
        : <StandView m={m} follow={follow} onToggleFollow={onToggleFollow} />}
    </>
  );
}
