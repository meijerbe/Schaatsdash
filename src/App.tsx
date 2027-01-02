import { lazy, Suspense, useEffect, useState } from "react";
import { ClipboardPaste, Ellipsis, ExternalLink, Trash2, Tv } from "lucide-react";
import { useFollow, useRace, type Mode } from "@/lib/hooks";
import { TRACKS, sourceUrl } from "@/lib/source";
import { clearRace } from "@/lib/db";
import { raceKey } from "@/lib/schema";
import { Button, Card, Pill, Tabs } from "@/components/ui";
import { LiveRail, LiveView } from "@/components/LiveView";
import { Page, Shell, WithRail } from "@/components/Shell";
import { SyncPanel } from "@/components/SyncPanel";
import { StandView } from "@/components/StandView";
import { TeamsView } from "@/components/TeamsView";
import { ImportDialog } from "@/components/ImportDialog";
import { CalendarView } from "@/components/CalendarView";
import { IsuCompetitionView, IsuEventView } from "@/components/IsuView";
import type { Src } from "@/lib/isu";

const SeasonView = lazy(() => import("@/components/SeasonView").then((m) => ({ default: m.SeasonView })));
const OddsCheck = lazy(() => import("@/components/OddsCheck").then((m) => ({ default: m.OddsCheck })));
const AnalyseView = lazy(() => import("@/components/AnalyseView").then((m) => ({ default: m.AnalyseView })));

type View = "live" | "analyse" | "stand" | "ploegen";

/**
 * Routes in de URL-hash, zodat elke wedstrijd een eigen link heeft (#/winkans-check = controle van het kansmodel):
 *   #/kalender · #/seizoen · #/Breda (marathonbaan) · #/isu/2027_NED_0002 (EK) · #/knsb/2027_NED_0003 (NK allround) · #/isu/2027_USA_0001/26
 */
function useRoute(): [string, (h: string) => void] {
  const read = () => location.hash.replace(/^#/, "") || "/kalender";
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => { setPath(read()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [path, (h) => { location.hash = h; }];
}

export default function App() {
  const [path, go] = useRoute();
  const isu = path.match(/^\/(isu|knsb)\/([^/]+)(?:\/(\d+))?/);
  return (
    <Shell path={path} go={go}>
      {path === "/kalender" ? <CalendarView go={go} />
        : path === "/seizoen" ? <Suspense fallback={<Loading />}><SeasonView go={go} /></Suspense>
        : path === "/winkans-check" ? <Suspense fallback={<Loading />}><OddsCheck /></Suspense>
        : isu?.[3] ? <IsuCompetitionView src={isu[1] as Src} eventId={isu[2]} nr={Number(isu[3])} go={go} />
        : isu ? <IsuEventView key={path} src={isu[1] as Src} eventId={isu[2]} go={go} />
        : <MarathonPage track={decodeURIComponent(path.replace(/^\//, "")) || "Breda"} go={go} />}
    </Shell>
  );
}

const Loading = () => <p className="p-6 text-sm text-ink-2">Laden…</p>;

function MarathonPage({ track, go }: { track: string; go: (h: string) => void }) {
  const setTrack = (t: string) => go(`/${encodeURIComponent(t)}`);
  const [mode, setMode] = useState<Mode>("live");
  const [view, setView] = useState<View>("live");
  const [pollMs, setPollMs] = useState(5000);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const { follow, followList, toggle: toggleFollow } = useFollow();
  const race = useRace(track, mode, pollMs);

  const feed = race.feed;
  // Geen verbinding mogelijk (bv. in de preview) en geen eigen data: toon voor Breda de demo
  useEffect(() => {
    if (mode === "live" && feed.status === "error" && !race.snapshots.length && track === "Breda") setMode("demo");
  }, [mode, feed.status, race.snapshots.length, track]);
  const trackOptions = feed.tracks.length
    ? feed.tracks.map((t) => ({ id: t.id, label: `${t.id}${t.name ? ` — ${t.name}` : ""}${t.date ? ` (${new Date(t.date).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })})` : ""}` }))
    : [...new Set([track, ...TRACKS])].map((t) => ({ id: t, label: t }));

  const age = useAge(race.current?.capturedAt);
  const r = race.current?.race;

  // Midden in een race lang geen passage: de bron hapert, ook als de verbinding open staat
  const delay = mode === "live" ? race.sync?.delay ?? 0 : 0;
  // Langer dan anderhalve ronde geen enkele passage is niet normaal. Met tv-vertraging zit er nog een buffer tussen.
  const patience = 1000 * (Math.max(45, 1.5 * (race.current?.stats.avgLap ?? 30)) + delay);
  const silent = race.current ? Date.now() - Date.parse(race.current.capturedAt) : 0;
  const midRace = !!race.current && (race.current.race.lapsToGo ?? 0) > 0 && (race.current.standings[0]?.laps ?? 0) > 0;
  const ended = race.ended;
  const stalled = midRace && !ended && silent > patience && silent < 3 * 3600_000;
  // Geen livebron, maar onze eigen opname is vers: dan gewoon als live tonen
  const recorded = mode === "live" && midRace && silent < patience && feed.status !== "live" && feed.status !== "fallback";
  const isLive = mode === "live" && !ended && !stalled && (feed.status === "live" || feed.status === "fallback" || recorded);
  return (
    <Page
      title={r?.title ?? track}
      meta={<>
        {mode === "demo" ? <Pill tone="warn">Demo, opgenomen stand</Pill>
          : ended ? <Pill>Afgelopen</Pill>
          : stalled ? <Pill tone="warn">Bron hapert, {age}</Pill>
          : recorded ? <Pill tone="live">Live via opname, {age}</Pill>
          : feed.status === "live" ? <Pill tone="live">Live, {age}</Pill>
          : feed.status === "fallback" ? <Pill tone="live">Live via server, {age}</Pill>
          : feed.status === "connecting" ? <Pill>Verbinden…</Pill>
          : race.current ? <Pill>Opgeslagen, {age}</Pill> : null}
        {r?.subtitle && <span>{r.subtitle}</span>}
        {mode === "live" && race.server.status === "ok" && <span>Historie uit opname</span>}
      </>}
      actions={<>
        <select value={track} onChange={(e) => { setTrack(e.target.value); setMode("live"); }}
          className="h-10 max-w-[15rem] rounded-lg border border-line bg-surface px-2 text-sm" aria-label="Baan">
          {trackOptions.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <Tabs<View> value={view} onChange={setView}
          items={[{ value: "live", label: "Live" }, { value: "analyse", label: "Analyse" }, { value: "stand", label: "Stand" }, { value: "ploegen", label: "Ploegen" }]} />
        {mode === "live" && race.sync && !ended && <Button onClick={() => setSyncing((x) => !x)} aria-expanded={syncing}><Tv className="size-4" />{delay ? `Tv: ${delay} s later` : "Gelijk met tv"}</Button>}
        <Menu>
          <Button onClick={() => setImporting(true)}><ClipboardPaste className="size-4" />Stand plakken</Button>
          <a href={sourceUrl(track)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-surface-2"><ExternalLink className="size-4" />Bron openen</a>
          {mode === "demo" ? <Button onClick={() => setMode("live")}>Naar live</Button> : track === "Breda" && <Button onClick={() => setMode("demo")}>Demo bekijken</Button>}
          {mode === "live" && race.current && <Button onClick={() => race.current && clearRace(raceKey(race.current.race))}><Trash2 className="size-4" />Opgeslagen standen wissen</Button>}
          {mode === "live" && feed.status === "fallback" && (
            <label className="flex h-10 items-center gap-2 px-3 text-sm">Ververs elke
              <select value={pollMs} onChange={(e) => setPollMs(+e.target.value)} className="h-8 rounded-md border border-line bg-surface px-1">
                {[3000, 5000, 10000, 30000].map((v) => <option key={v} value={v}>{v / 1000} s</option>)}
              </select>
            </label>
          )}
        </Menu>
      </>}
      foot={<>Data: livemarathon.schaatsen.nl (KNSB). {race.snapshots.length} stand(en) vastgelegd voor deze wedstrijd. Rondesnelheden op basis van 400 m.</>}
    >
      {mode === "live" && !ended && ((feed.status === "error" && !recorded) || stalled) && (
        <Card className="border-s4/50 text-sm">
          <b>De livebron van de KNSB reageert niet.</b>{" "}
          {race.current ? <>Dit is de laatste stand, van {new Date(race.current.capturedAt).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}. </> : null}
          We blijven het proberen; je hoeft niet te verversen.
        </Card>
      )}

      {syncing && race.sync && !ended && <SyncPanel sync={race.sync} total={race.current?.race.lapsTotal ?? null} onClose={() => setSyncing(false)} />}

      {!race.current ? (
        <Card className="grid place-items-center gap-3 py-16 text-center">
          <p className="text-ink-2">Nog geen stand voor {track}.</p>
          <Button variant="solid" onClick={() => setImporting(true)}><ClipboardPaste className="size-4" />Stand plakken</Button>
        </Card>
      ) : (
        <WithRail rail={view === "ploegen" ? null : <LiveRail m={race} follow={follow} onToggleFollow={toggleFollow} />}>
          {(inline) => view === "live" ? <LiveView m={race} follow={follow} onToggleFollow={toggleFollow} live={isLive} delay={delay} ended={ended} inline={inline} />
            : view === "analyse" ? <div className="grid gap-4"><Suspense fallback={<Card>Grafieken laden…</Card>}><AnalyseView m={race} followList={followList} /></Suspense>{inline}</div>
            : view === "stand" ? <StandView m={race} follow={follow} onToggleFollow={toggleFollow} />
            : <TeamsView m={race} />}
        </WithRail>
      )}

      {importing && (
        <ImportDialog track={track} onClose={() => setImporting(false)} onDone={() => { setImporting(false); setMode("live"); }} />
      )}
    </Page>
  );
}

/** Zelden gebruikte acties, uit de weg. */
function Menu({ children }: { children: React.ReactNode }) {
  return (
    <details className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
      <summary aria-label="Meer opties" className="grid size-10 cursor-pointer list-none place-items-center rounded-lg border border-line bg-surface hover:bg-surface-2 [&::-webkit-details-marker]:hidden"><Ellipsis className="size-4" /></summary>
      <div className="absolute right-0 z-10 mt-1 grid w-max justify-items-start rounded-lg border border-line bg-surface p-1 shadow-lg">{children}</div>
    </details>
  );
}

function useAge(iso?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s geleden` : s < 3600 ? `${Math.round(s / 60)} min geleden` : new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
}
