import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { getPersonalBests, getResults, getSkaterBests, type IsuChampionship, type IsuCompetition, type IsuResult, type PrBest, type Src } from "@/lib/isu";
import { buildAllround, buildStages, stageNr, type Row, type ToRide } from "@/lib/allround";
import { useScopedFollow } from "@/lib/hooks";
import { useOdds } from "@/lib/useOdds";
import { cn, fmtTime } from "@/lib/format";
import { Card, CardTitle, Pill, Tabs } from "./ui";
import { PairCard } from "./PairCard";

const OddsCard = lazy(() => import("./OddsCard").then((x) => ({ default: x.OddsCard })));
const LiveCharts = lazy(() => import("./LiveCharts").then((x) => ({ default: x.LiveCharts })));
const ChampionshipAnalysis = lazy(() => import("./ChampionshipCharts").then((x) => ({ default: x.ChampionshipAnalysis })));

export const signed = (s: number, d = 2) => `${s < 0 ? "−" : "+"}${fmtTime(Math.abs(s), d)}`;
/** "3000 meter" / "1th 500m" → "3000 m" */
export const short = (n: string) => n.replace(/\s*met(er|re)s?$/i, " m").replace(/(\d)m$/, "$1 m").replace("1th", "1e").replace("1st", "1e").replace("2nd", "2e");
const pts = (p: number | null) => (p == null ? "–" : p.toFixed(3));

/** Uitslagen van alle afstanden: live elke 3 s, de rest alleen als er iets wijzigt. */
function useStageData(src: Src, eventId: string, ch: IsuChampionship, comps: IsuCompetition[]) {
  const [results, setResults] = useState<Map<number, IsuResult[]>>(new Map());
  const [pbs, setPbs] = useState<Map<number, Map<number, number>>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const nrs = ch.stages.map((s) => stageNr(s.competition));
  const key = nrs.join(",");
  const state = nrs.map((n) => { const c = comps.find((x) => x.scheduleNumber === n); return { n, live: !!c?.isLive, v: `${c?.lastUpdate}|${c?.isLive}|${c?.isOfficial}` }; });

  useEffect(() => {
    const ac = new AbortController();
    setPbs(new Map());
    for (const n of nrs)
      getPersonalBests(src, eventId, n, ac.signal).then((m) => setPbs((p) => new Map(p).set(n, m)), () => { /* geen PR's: kolom blijft leeg */ });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, eventId, key]);

  // Per afstand een eigen effect-sleutel: alleen gewijzigde afstanden opnieuw ophalen
  const versions = state.map((s) => `${s.n}:${s.live ? "live" : s.v}`).join(";");
  useEffect(() => {
    const ac = new AbortController();
    const load = (n: number) => getResults(src, eventId, n, ac.signal).then(
      (r) => { setResults((m) => new Map(m).set(n, r)); setError(null); },
      (e: Error) => { if (e.name !== "AbortError") setError(e.message); });
    nrs.forEach(load);
    const live = state.filter((s) => s.live).map((s) => s.n);
    const t = live.length ? setInterval(() => live.forEach(load), 3000) : undefined;
    return () => { ac.abort(); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, eventId, versions]);

  // PR's per afstand verschijnen pas met de startlijst. Voor de afstanden daarna: het rijdersprofiel (één keer per rijder).
  const [bests, setBests] = useState<Map<number, Map<string, PrBest>>>(new Map());
  const ids = [...new Set((results.get(nrs[0]) ?? []).flatMap((r) => (r.competitor.skater ? [r.competitor.skater.id] : [])))].sort((a, b) => a - b).join(",");
  const [bestsReady, setBestsReady] = useState(false);
  useEffect(() => {
    setBestsReady(false);
    if (!ids) return;
    const ac = new AbortController();
    Promise.all(ids.split(",").map(Number).map((id) => getSkaterBests(src, id, ac.signal).then((m) => [id, m] as const, () => null)))
      .then((l) => { if (!ac.signal.aborted) { setBests(new Map(l.filter((x) => x != null))); setBestsReady(true); } });
    return () => ac.abort();
  }, [src, ids]);

  const merged = useMemo(() => {
    const out = new Map<number, Map<number, number>>();
    for (const n of key.split(",").map(Number)) {
      const dist = comps.find((c) => c.scheduleNumber === n)?.distance.identifier;
      const m = new Map<number, number>();
      if (dist) for (const [id, b] of bests) { const t = b.get(dist)?.time; if (t != null) m.set(id, t); }
      for (const [id, t] of pbs.get(n) ?? []) m.set(id, t);
      out.set(n, m);
    }
    return out;
  }, [key, comps, bests, pbs]);

  return { results, bests, bestsReady, pbs: merged, error, loaded: nrs.every((n) => results.has(n)) };
}

/** Allround- of sprinttoernooi: virtueel klassement, wie moet nog rijden en wat is er nodig. */
export function ChampionshipView({ src, eventId, ch, comps, go }: {
  src: Src; eventId: string; ch: IsuChampionship; comps: IsuCompetition[]; go: (h: string) => void;
}) {
  const { results, pbs, bests, bestsReady, error, loaded } = useStageData(src, eventId, ch, comps);
  const [view, setView] = useState<"stand" | "analyse">("stand");
  const { follow, followList, toggle } = useScopedFollow(`${src}:${eventId}:${ch.category}`);
  const stages = useMemo(() => buildStages(ch, comps, results), [ch, comps, results]);
  const m = useMemo(() => buildAllround(stages, pbs), [stages, pbs]);
  const chance = useOdds(stages, pbs, bests, bestsReady);

  if (error && !loaded) return <Card className="text-sm text-bad">Uitslagen ophalen mislukt: {error}</Card>;
  if (!loaded) return <Card className="text-sm text-ink-2">Klassement laden…</Card>;
  if (!m.rows.length) return <Card className="text-sm text-ink-2">Nog geen startlijst gepubliceerd.</Card>;

  const riding = m.toRide.filter((r) => r.lap > 0);
  const lapCount = m.cur.comp?.distance.lapCount ?? 0;
  const live = !!m.cur.comp?.isLive;
  const waiting = m.toRide.filter((r) => r.lap === 0);
  const nextPair = waiting[0]?.pair ?? null;
  const pairs = <PairCard src={src} stages={stages} k={m.k} finished={m.finished} pbs={pbs} chance={chance} />;
  const star = (nr: number) => <FollowStar on={follow.has(nr)} onClick={() => toggle(nr)} />;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {stages.map((s, i) => {
          const state = m.finished || i < m.k ? "klaar" : i === m.k ? (live ? "live" : m.riddenNow ? "bezig" : "volgende") : "";
          return (
            <button key={s.nr} onClick={() => go(`/${src}/${eventId}/${s.nr}`)}
              className={cn("rounded-xl border border-line px-3 py-2 text-left hover:bg-surface-2", i === m.k && !m.finished && "border-accent")}>
              <span className="block font-semibold">{short(s.name)}</span>
              <span className={cn("block text-xs", state === "live" ? "font-semibold text-good" : "text-ink-2")}>
                {state || (s.comp ? new Date(s.comp.start).toLocaleString("nl-NL", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "gepland")}
              </span>
            </button>
          );
        })}
      </div>

      <Tabs value={view} onChange={setView} items={[{ value: "stand", label: m.finished ? "Stand" : "Live stand" }, { value: "analyse", label: "Analyse" }]} />
      {view === "analyse" ? (
        <Suspense fallback={<Card className="text-sm text-ink-2">Grafieken laden…</Card>}>
          <ChampionshipAnalysis src={src} m={m} stages={stages} pbs={pbs} follow={followList} />
        </Suspense>
      ) : (<>
      {riding.length > 0 && (
        <Card className="border-good/50">
          <CardTitle right={<Pill tone="live">Rit {riding[0].pair}</Pill>}>Nu op het ijs · {m.cur.name}</CardTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            {riding.map((r) => (
              <div key={r.nr} className="rounded-xl bg-surface-2 p-3">
                <div className="flex items-center gap-2">
                  {star(r.nr)}
                  <span className="min-w-0 truncate text-lg font-bold">{r.name}</span>
                  <span className="ml-auto text-xs text-ink-2">{laneLabel(r.lane)}</span>
                </div>
                <div className="tabular mt-1 flex items-baseline gap-3">
                  <span className="text-2xl font-bold">{fmtTime(r.passage, 2)}</span>
                  <span className="text-sm text-ink-2">ronde {r.lap}/{lapCount}</span>
                </div>
                {r.virtual != null && m.lead && (
                  <p className="tabular mt-1 text-sm">
                    Klassement: <b className={r.virtual <= 0 ? "text-good" : ""}>{signed(r.virtual)} s</b>{" "}
                    <span className="text-ink-2">t.o.v. {surname(m.lead.name)} op dit punt</span>
                  </p>
                )}
                {r.needLead != null && (
                  <p className="tabular text-sm text-ink-2">
                    Nodig voor de leiding: {fmtTime(r.needLead, 2)}
                    {r.passage != null && lapCount > r.lap && <>, dus nog {lapCount - r.lap}× <b className="text-ink">{((r.needLead - r.passage) / (lapCount - r.lap)).toFixed(1)}</b></>}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
      {!m.finished && pairs}
      {(m.riddenNow || riding.length > 0) && (
        <Suspense fallback={<Card className="h-96 text-sm text-ink-2">Grafiek laden…</Card>}>
          <LiveCharts key={m.cur.nr} m={m} follow={followList} src={src} pbs={pbs} />
        </Suspense>
      )}
      <Suspense fallback={null}><OddsCard stages={stages} odds={chance} finished={m.finished} follow={followList} /></Suspense>
      {m.finished && pairs}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="p-0!">
          <div className="p-4 pb-1">
            <CardTitle>{m.finished ? "Eindklassement" : m.upTo === 0 ? "Klassement" : `Klassement na ${stages[m.upTo - 1].name}${m.riddenNow ? " (virtueel)" : ""}`}</CardTitle>
            {m.riddenNow && !m.finished && <p className="-mt-2 mb-2 text-xs text-ink-2">Alleen rijders die de {m.cur.name} al gereden hebben ({m.ranking.length} van {m.ranking.length + m.toRide.length}).</p>}
          </div>
          <div className="overflow-x-auto">
            <table className="tabular w-full text-sm">
              <thead className="text-xs text-ink-2">
                <tr>
                  <th className="w-9" /><th className="px-1 py-2 text-left">Pl</th><th className="text-left">Naam</th>
                  <th className="px-2 text-right">Punten</th>
                  <th className="px-3 text-right"><span className="block">Achter</span><span className="block whitespace-nowrap font-normal">op {short(m.refStage.name)}</span></th>
                  {stages.map((s) => <th key={s.nr} className="whitespace-nowrap px-2 text-right">{short(s.name)}</th>)}
                </tr>
              </thead>
              <tbody>
                {m.upTo > 0 && m.ranking.map((r) => (
                  <tr key={r.nr} className={cn("border-t border-line", follow.has(r.nr) && "bg-accent/10")}>
                    <td className="pl-3">{star(r.nr)}</td>
                    <td className="px-1 py-2 font-semibold">{r.pos}</td>
                    <NameCell r={r} src={src} />
                    <td className="px-2 text-right font-semibold">{pts(r.total)}</td>
                    <td className="px-3 text-right">{r.pos === 1 ? "" : `+${fmtTime(r.gapSec, 2)}`}</td>
                    <StageCells r={r} />
                  </tr>
                ))}
                {m.rest.map((r) => (
                  <tr key={r.nr} className="border-t border-line text-ink-2">
                    <td className="pl-3">{star(r.nr)}</td><td className="px-1 py-2">–</td>
                    <NameCell r={r} src={src} />
                    <td className="px-2 text-right">{r.done ? pts(r.total) : "–"}</td><td />
                    <StageCells r={r} />
                  </tr>
                ))}
                {m.upTo === 0 && <tr><td colSpan={9} className="px-4 py-4 text-ink-2">Nog geen uitslagen.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="p-3 text-xs text-ink-2">
            Punten = tijd per 500 m. Achterstand is omgerekend naar seconden op de {m.refStage.name}. Klein cijfer = plaats op die afstand.
          </p>
        </Card>

        {!m.finished && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <Card className="p-0!">
              <div className="p-4 pb-1"><CardTitle>Moet nog rijden · {m.cur.name}</CardTitle></div>
              <div className="overflow-x-auto">
                <table className="tabular w-full text-sm">
                  <thead className="text-xs text-ink-2">
                    <tr><th className="w-9" /><th className="px-1 py-2 text-left">Rit</th><th className="text-left">Naam</th><th className="px-2 text-right">Nodig voor 1e</th><th className="px-2 text-right">PR</th><th className="px-3 text-right">Ruimte</th></tr>
                  </thead>
                  <tbody>{waiting.map((r) => <WaitRow key={r.nr} r={r} on={follow.has(r.nr)} star={star(r.nr)} next={r.pair != null && r.pair === nextPair} />)}</tbody>
                </table>
              </div>
              <p className="p-3 text-xs text-ink-2">
                {m.lead
                  ? <>Tijd om {surname(m.lead.name)} ({pts(m.lead.total)}) van de leiding te rijden. Ruimte = nodig min PR: <span className="text-good">positief</span> betekent dat een PR niet eens nodig is.</>
                  : "Zodra de eerste rijder deze afstand heeft gereden, staat hier de tijd die nodig is voor de leiding."}
              </p>
            </Card>

            {m.projection.length > 2 && (
              <Card>
                <CardTitle>Prognose op basis van PR's</CardTitle>
                <ol className="tabular grid gap-1 text-sm">
                  {m.projection.slice(0, 8).map((p, i) => (
                    <li key={p.row.nr} className={cn("grid grid-cols-[1.5rem_minmax(0,1fr)_auto_4.5rem] gap-2 rounded-lg px-2 py-1", follow.has(p.row.nr) && "bg-accent/10")}>
                      <span className="font-semibold">{i + 1}</span><span className="truncate">{p.row.name}</span>
                      <span>{pts(p.total)}</span><span className="text-right text-ink-2">{i ? `+${(p.total - m.projection[0].total).toFixed(3)}` : ""}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-ink-2">Gereden punten plus het PR op elke resterende afstand. PR’s komen vaak van snelle hooglandbanen, dus dit is een richting en geen voorspelling.</p>
              </Card>
            )}
          </div>
        )}
      </div>
      </>)}
    </div>
  );
}

function WaitRow({ r, on, star, next }: { r: ToRide; on: boolean; star: React.ReactNode; next: boolean }) {
  const room = r.needLead != null && r.pb != null ? r.needLead - r.pb : null;
  return (
    <tr className={cn("border-t border-line", on && "bg-accent/10")}>
      <td className="pl-3">{star}</td>
      <td className="px-1 py-2 text-ink-2">{r.pair ?? "–"}</td>
      <td className="max-w-[10rem] truncate font-medium">{r.name}{next && <span className="ml-1 text-xs font-normal text-accent">volgende</span>}</td>
      <td className="px-2 text-right font-semibold">{r.needLead != null ? fmtTime(r.needLead, 2) : "–"}</td>
      <td className="px-2 text-right text-ink-2">{r.pb != null ? fmtTime(r.pb, 2) : "–"}</td>
      <td className={cn("px-3 text-right", room != null && room >= 0 && "font-semibold text-good")}>{room != null ? signed(room, 1) : "–"}</td>
    </tr>
  );
}

function NameCell({ r, src }: { r: Row; src: Src }) {
  return <td className="whitespace-nowrap pr-2 font-medium">{r.name}{src === "isu" && <span className="ml-1 text-xs font-normal text-ink-2">{r.country}</span>}</td>;
}

function StageCells({ r }: { r: Row }) {
  return <>{r.times.map((t, i) => (
    <td key={i} className="whitespace-nowrap px-2 text-right text-ink-2">
      {t == null ? "–" : <>{fmtTime(t, 2)}<sup className={cn("ml-0.5", (r.ranks[i] ?? 99) <= 3 && "font-bold text-accent")}>{r.ranks[i]}</sup></>}
    </td>
  ))}</>;
}

export function FollowStar({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button aria-label={on ? "Niet meer volgen" : "Volgen"} onClick={onClick} className={cn("align-middle", on ? "text-accent" : "text-ink-2 hover:text-ink")}>
      <Star className={cn("size-4", on && "fill-current")} />
    </button>
  );
}

export const laneLabel = (l: string | null | undefined) => (l === "I" ? "binnenbaan" : l === "O" ? "buitenbaan" : "");
/** "Jade Groenewoud" → "J. Groenewoud" (achternamen komen dubbel voor) */
export const surname = (n: string) => { const [first, ...rest] = n.split(" "); return rest.length ? `${first[0]}. ${rest.join(" ")}` : n; };
