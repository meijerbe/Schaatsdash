import { lazy, Suspense, useEffect, useState } from "react";
import { ClipboardPaste, ExternalLink, Maximize, Moon, MonitorSmartphone, Sun, Trash2 } from "lucide-react";
import { useFollow, useRace, useTheme, useWakeLock, type Mode } from "@/lib/hooks";
import { TRACKS, sourceUrl } from "@/lib/source";
import { clearRace } from "@/lib/db";
import { raceKey } from "@/lib/schema";
import { Button, Card, Pill, Tabs } from "@/components/ui";
import { LiveView } from "@/components/LiveView";
import { StandView } from "@/components/StandView";
import { TeamsView } from "@/components/TeamsView";
import { ImportDialog } from "@/components/ImportDialog";

const AnalyseView = lazy(() => import("@/components/AnalyseView").then((m) => ({ default: m.AnalyseView })));

type View = "live" | "analyse" | "stand" | "ploegen";

/** Baan staat in de URL-hash (#/Breda), zodat je een link per wedstrijd kunt delen. */
function useTrack(): [string, (t: string) => void] {
  const read = () => decodeURIComponent(location.hash.replace(/^#\/?/, "")) || "Breda";
  const [track, setTrack] = useState(read);
  useEffect(() => {
    const on = () => setTrack(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [track, (t) => { location.hash = `/${encodeURIComponent(t)}`; }];
}

export default function App() {
  const [track, setTrack] = useTrack();
  const [mode, setMode] = useState<Mode>("live");
  const [view, setView] = useState<View>("live");
  const [pollMs, setPollMs] = useState(5000);
  const [importing, setImporting] = useState(false);
  const { theme, toggle: toggleTheme } = useTheme();
  const { follow, followList, toggle: toggleFollow } = useFollow();
  const wake = useWakeLock();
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

  return (
    <div className="mx-auto max-w-[1400px] px-3 pb-10 pt-3 sm:px-5">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <div className="flex items-center gap-2">
            <select
              value={track}
              onChange={(e) => { setTrack(e.target.value); setMode("live"); }}
              className="h-9 max-w-[60vw] rounded-lg border border-line bg-surface px-2 text-sm font-semibold"
              aria-label="Baan"
            >
              {trackOptions.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            {mode === "demo" ? <Pill tone="warn">Demo · opgenomen stand</Pill>
              : feed.status === "live" ? <Pill tone="live">Live · {age}</Pill>
              : feed.status === "fallback" ? <Pill tone="live">Live via server · {age}</Pill>
              : feed.status === "connecting" ? <Pill>Verbinden…</Pill>
              : race.current ? <Pill>Opgeslagen · {age}</Pill> : null}
          </div>
          <h1 className="mt-1 truncate text-xl font-bold sm:text-2xl">{r?.title ?? track}</h1>
          {r?.subtitle && <p className="truncate text-sm text-ink-2">{r.subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button onClick={() => setImporting(true)} title="Stand plakken"><ClipboardPaste className="size-4" /><span className="hidden sm:inline">Plakken</span></Button>
          {wake.supported && (
            <Button onClick={wake.toggle} title="Scherm aan houden" className={wake.on ? "text-accent" : ""}>
              <MonitorSmartphone className="size-4" /><span className="hidden sm:inline">{wake.on ? "Scherm blijft aan" : "Scherm aan"}</span>
            </Button>
          )}
          <Button onClick={() => document.documentElement.requestFullscreen?.()} title="Volledig scherm" aria-label="Volledig scherm"><Maximize className="size-4" /></Button>
          <Button onClick={toggleTheme} aria-label="Licht/donker">{theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}</Button>
          <a href={sourceUrl(track)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-xl px-3 text-ink-2 hover:bg-surface-2" aria-label="Bron openen"><ExternalLink className="size-4" /></a>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs<View>
          value={view}
          onChange={setView}
          items={[{ value: "live", label: "Live" }, { value: "analyse", label: "Analyse" }, { value: "stand", label: "Stand" }, { value: "ploegen", label: "Ploegen" }]}
        />
        <div className="ml-auto flex items-center gap-2 text-sm text-ink-2">
          {mode === "live" && feed.status === "fallback" && (
            <label className="flex items-center gap-1">
              ververs
              <select value={pollMs} onChange={(e) => setPollMs(+e.target.value)} className="h-8 rounded-lg border border-line bg-surface px-1">
                {[3000, 5000, 10000, 30000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}
              </select>
            </label>
          )}
          {mode === "demo"
            ? <Button variant="outline" onClick={() => setMode("live")}>Naar live</Button>
            : track === "Breda" && <Button variant="outline" onClick={() => setMode("demo")}>Demo</Button>}
          {mode === "live" && race.current && (
            <Button title="Opgeslagen standen van deze wedstrijd wissen" aria-label="Wissen" onClick={() => race.current && clearRace(raceKey(race.current.race))}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {mode === "live" && feed.status === "error" && (
        <Card className="mb-4 border-s4/50 text-sm">
          <b>Geen live-verbinding.</b> {feed.error} Laatste opgeslagen stand blijft staan; je kunt ook de stand plakken.
        </Card>
      )}

      {!race.current ? (
        <Card className="grid place-items-center gap-3 py-16 text-center">
          <p className="text-ink-2">Nog geen stand voor {track}.</p>
          <Button variant="solid" onClick={() => setImporting(true)}><ClipboardPaste className="size-4" />Stand plakken</Button>
        </Card>
      ) : view === "live" ? (
        <LiveView m={race} follow={follow} onToggleFollow={toggleFollow} />
      ) : view === "analyse" ? (
        <Suspense fallback={<Card>Grafieken laden…</Card>}><AnalyseView m={race} followList={followList} /></Suspense>
      ) : view === "stand" ? (
        <StandView m={race} follow={follow} onToggleFollow={toggleFollow} />
      ) : (
        <TeamsView m={race} />
      )}

      <footer className="mt-6 text-xs text-ink-2">
        Data: livemarathon.schaatsen.nl (KNSB). {race.snapshots.length} stand(en) vastgelegd voor deze wedstrijd. Ronde-snelheden op basis van 400 m.
      </footer>

      {importing && (
        <ImportDialog track={track} onClose={() => setImporting(false)} onDone={() => { setImporting(false); setMode("live"); }} />
      )}
    </div>
  );
}

function useAge(iso?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s geleden` : s < 3600 ? `${Math.round(s / 60)} min geleden` : new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
}
