import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Radio } from "lucide-react";
import {
  getPersonalBests, getResults, listChampionships, listCompetitions, listEvents, massStartToModel, SRC,
  type IsuCompetition, type IsuEvent, type IsuResult, type Src,
} from "@/lib/isu";
import { buildModel, useScopedFollow } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { Card, Pill, Tabs } from "./ui";
import { Page, RailBlock, WithRail } from "./Shell";
import { LiveRail, LiveView } from "./LiveView";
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
    <Page
      title={ev?.name ?? "Toernooi laden…"}
      meta={ev && <span>{ev.track.name}, {ev.track.city} ({ev.track.country}), {dates(ev)}</span>}
      actions={chs.length > 0 && (
        <div className="max-w-full overflow-x-auto">
          <Tabs value={active} onChange={setTab} items={[...chs.map((c) => ({ value: c.identifier, label: champLabel(c.type, c.category) })), { value: "programma", label: "Programma" }]} />
        </div>
      )}
      foot={<>Bron: {SRC[src].credit}. Tijden in je lokale tijdzone.</>}
    >
      {comps.error && <Card className="text-sm text-bad">Programma ophalen mislukt: {comps.error}</Card>}
      {!comps.data && !comps.error && <Card>Programma laden…</Card>}
      {comps.data?.length === 0 && (
        <Card className="text-sm text-ink-2">
          Nog geen programma gepubliceerd. {SRC[src].label} zet dat meestal pas kort voor het toernooi online; deze pagina vult zich dan vanzelf,
          met bij een allround- of sprinttoernooi ook het live klassement.
        </Card>
      )}
      {ch && comps.data && (
        <RinkAltitude.Provider value={ev?.track.altitude ?? null}>
          <ChampionshipView key={ch.identifier} src={src} eventId={eventId} ch={ch} comps={comps.data} go={go} />
        </RinkAltitude.Provider>
      )}
      {!ch && (champs.data || champs.error) && byDay.length > 0 && (
        <div className="grid items-start gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">
          {byDay.map(([day, list]) => <Card key={day}><h2 className="mb-2 text-base font-bold first-letter:uppercase">{day}</h2><Program list={list} go={(nr) => go(`/${src}/${eventId}/${nr}`)} /></Card>)}
        </div>
      )}
    </Page>
  );
}

const dates = (e: IsuEvent) => {
  const f = (d: string) => new Date(d).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });
  return e.start === e.end ? f(e.start) : `${new Date(e.start).toLocaleDateString("nl-NL", { day: "numeric", ...(e.start.slice(0, 7) !== e.end.slice(0, 7) && { month: "long" as const }) })} t/m ${f(e.end)}`;
};

/** Onderdelen op volgorde van aanvang, met de stand van zaken. */
function Program({ list, go, current }: { list: IsuCompetition[]; go: (nr: number) => void; current?: number }) {
  return (
    <ul className="-mx-2 grid gap-0.5">
      {list.map((c) => (
        <li key={c.scheduleNumber}>
          <button onClick={() => go(c.scheduleNumber)} aria-current={c.scheduleNumber === current ? "page" : undefined}
            className={cn("grid w-full grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2", c.isLive && "bg-good/10", c.scheduleNumber === current && "bg-surface-2 font-semibold")}>
            <span className="tabular text-sm text-ink-2">{new Date(c.start).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>
            <span className="min-w-0"><span className="block truncate text-sm">{c.title}</span>{c.division === "B" && <span className="block text-xs font-normal text-ink-2">B-divisie</span>}</span>
            {c.isLive ? <Pill tone="live">Live</Pill> : <span className="text-xs font-normal text-ink-2">{c.isOfficial ? "uitslag" : "gepland"}</span>}
          </button>
        </li>
      ))}
    </ul>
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

  const sameDay = (comps.data ?? []).filter((c) => comp && new Date(c.start).toDateString() === new Date(comp.start).toDateString());
  const programme = sameDay.length > 1 && <RailBlock title="Programma" right={new Date(comp!.start).toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })}><Program list={sameDay} current={nr} go={(n) => go(`/${src}/${eventId}/${n}`)} /></RailBlock>;

  return (
    <Page
      title={comp?.title ?? "Onderdeel laden…"}
      meta={<>
        <button onClick={() => go(`/${src}/${eventId}`)} className="inline-flex min-h-8 items-center gap-1.5 underline decoration-line underline-offset-4 hover:text-ink"><ArrowLeft className="size-4" />{ev?.name ?? "Toernooi"}</button>
        {comp && <span>{catLabel(comp.category)}{ev && `, ${ev.track.city}`}</span>}
        {live ? <Pill tone="live">Live, elke 3 s</Pill> : comp?.isOfficial ? <Pill>Officiële uitslag</Pill> : null}
      </>}
      foot={<>Bron: {SRC[src].credit}.</>}
    >
      {res.error && <Card className="text-sm text-bad">Uitslag ophalen mislukt: {res.error}</Card>}
      {comp && res.data && (res.data.length === 0 ? (
        <Card className="text-sm text-ink-2"><Radio className="mr-1 inline size-4" />Nog geen deelnemers of tijden. {live ? "Wacht op de start…" : ""}</Card>
      ) : comp.type === "MS" && ev ? (
        <MassStart ev={ev} comp={comp} results={res.data} live={live} view={view} setView={setView} follow={follow} followList={followList} onToggleFollow={onToggleFollow} />
      ) : (
        <WithRail rail={programme}>
          {(inline) => <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><Suspense fallback={<Card>Laden…</Card>}><IndividualView comp={comp} results={res.data!} pbs={pbs.data} follow={follow} onToggleFollow={onToggleFollow} /></Suspense>{inline}</div>}
        </WithRail>
      ))}
    </Page>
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
      <WithRail rail={<LiveRail m={m} follow={follow} onToggleFollow={onToggleFollow} />}>
        {(inline) => view === "live" ? <LiveView m={m} follow={follow} onToggleFollow={onToggleFollow} live={live} inline={inline} />
          : view === "analyse" ? <Suspense fallback={<Card>Grafieken laden…</Card>}><AnalyseView m={m} followList={followList} teamLabel="Land" /></Suspense>
          : <StandView m={m} follow={follow} onToggleFollow={onToggleFollow} />}
      </WithRail>
    </>
  );
}
