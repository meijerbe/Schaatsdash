import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { isDone, type Stage, type ToRide } from "@/lib/allround";
import { briefs, headToHead, initials, liveFacts, pairOf, stageFacts, type Brief, type Fact } from "@/lib/facts";
import type { Src } from "@/lib/isu";
import { usePaces } from "@/lib/prpace";
import type { OddsState } from "@/lib/useOdds";
import { cn, fmtTime } from "@/lib/format";
import { Button, Card, CardTitle, Pill, Tabs } from "./ui";
import { laneLabel, short, signed } from "./ChampionshipView";

/** Wie er nu rijdt, met de naam van de klassementsleider om tegen af te zetten */
export interface Riding { list: ToRide[]; lead: string | null }

/** Rit voor rit: achtergrond vooraf en weetjes achteraf, in de stijl van een commentatorscherm. */
export function PairCard({ src, stages, k, finished, pbs, chance, riding }: { src: Src; stages: Stage[]; k: number; finished: boolean; pbs: Map<number, Map<number, number>>; chance: OddsState; riding: Riding }) {
  // null = automatisch: volg de rit op het ijs of de volgende rit
  const [pick, setPick] = useState<{ stage: number; pair: number | null } | null>(null);
  const listed = stages.flatMap((s, i) => (s.results.some((r) => r.startNumber != null) ? [i] : []));
  const cur = pick?.stage ?? (listed.includes(k) ? k : listed.at(-1) ?? 0);
  const s = stages[cur];
  const { paces } = usePaces(src, s, pbs);
  const numbers = useMemo(() => [...new Set(s.results.map(pairOf))].filter((p) => p > 0).sort((a, b) => a - b), [s]);
  const open = (p: number) => s.results.some((r) => pairOf(r) === p && r.status == null && !isDone(r));
  const busy = numbers.filter((p) => open(p) && s.results.some((r) => pairOf(r) === p && r.laps.length > 0));
  const auto = busy[0] ?? numbers.find(open) ?? numbers.at(-1) ?? 0;
  const pair = pick?.pair != null && numbers.includes(pick.pair) ? pick.pair : auto;
  const complete = numbers.length > 0 && !numbers.some(open);
  const spb = pbs.get(s.nr);
  const facts = useMemo(() => stageFacts(stages, cur, paces, spb, chance.done ? chance.list : [], complete), [stages, cur, paces, spb, chance, complete]);
  const riders = useMemo(() => briefs(stages, cur, pair, paces, spb, chance.x, chance.list), [stages, cur, pair, paces, spb, chance]);
  if (!listed.length || !riders.length) return null;

  const i = numbers.indexOf(pair), go = (p: number) => setPick({ stage: cur, pair: p });
  const state = busy.includes(pair) ? "live" : open(pair) ? "wacht" : "klaar";
  const nameOf = new Map(s.results.map((r) => [r.competitor.number, r.competitor.skater ? initials(`${r.competitor.skater.firstName} ${r.competitor.skater.lastName}`) : `#${r.competitor.number}`]));
  // Tijdens de afstand het nieuwste eerst; daarna het opvallendste, hooguit twee per rijder
  const feed: Fact[] = [];
  for (const f of complete ? facts : [...facts].sort((a, b) => b.pair - a.pair || b.w - a.w)) {
    if (f.still && f.w >= 5 && feed.filter((g) => g.nr === f.nr).length < 2 && feed.length < 8) feed.push(f);
  }

  return (
    <Card className={state === "live" ? "border-good/50" : ""}>
      <CardTitle right={
        <span className="flex items-center gap-1">
          <Button aria-label="Vorige rit" className="size-9 px-0" disabled={i <= 0} onClick={() => go(numbers[i - 1])}><ChevronLeft className="size-4" /></Button>
          <span className="tabular min-w-20 text-center text-sm font-semibold">Rit {pair} van {numbers.at(-1)}</span>
          <Button aria-label="Volgende rit" className="size-9 px-0" disabled={i >= numbers.length - 1} onClick={() => go(numbers[i + 1])}><ChevronRight className="size-4" /></Button>
        </span>
      }>Rit voor rit</CardTitle>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {listed.length > 1 && <div className="max-w-full overflow-x-auto"><Tabs value={String(cur)} onChange={(v) => setPick({ stage: Number(v), pair: null })} items={listed.map((n) => ({ value: String(n), label: short(stages[n].name) }))} /></div>}
        {state === "live" ? <Pill tone="live">Op het ijs</Pill> : state === "wacht" ? <Pill>{pair === auto ? "Volgende rit" : "Nog te rijden"}</Pill> : null}
        {pick && !finished && <Button className="h-9 text-accent" onClick={() => setPick(null)}>Volg live</Button>}
      </div>

      <div className={cn("grid gap-3", riders.length > 1 && "@lg:grid-cols-2")}>
        {riders.map((r) => <Rider key={r.nr} r={r} s={s} k={cur} solo={riders.length === 1} ride={cur === k ? riding : null} facts={facts.filter((f) => f.nr === r.nr).slice(0, 5)} />)}
      </div>
      {riders.length === 2 && <Versus stages={stages} k={cur} a={riders[0]} b={riders[1]} open={state !== "klaar"} />}

      {feed.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold">Opvallend op de {short(s.name)}</h3>
          <ul className="grid gap-x-6 gap-y-1.5 text-sm @2xl:grid-cols-2">
            {feed.map((f) => (
              <li key={`${f.nr}-${f.text}`}>
                <button className="w-full rounded-lg px-2 py-1 text-left hover:bg-surface-2" onClick={() => go(f.pair)}>
                  <b>{nameOf.get(f.nr)}</b> <span className="text-xs text-ink-2">rit {f.pair}</span><span className="tabular block text-ink-2">{f.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Rider({ r, s, k, facts, solo, ride }: { r: Brief; s: Stage; k: number; facts: Fact[]; solo: boolean; ride: Riding | null }) {
  const done = isDone(r.res), live = !done && r.res.laps.length > 0 ? liveFacts(s, r.res, r.pace) : [];
  const now = ride?.list.find((x) => x.nr === r.nr), laps = s.comp?.distance.lapCount ?? 0;
  const race = r.pace?.race, f = r.pace?.factor;
  const lines: [string, React.ReactNode][] = [];
  if (k > 0) lines.push(["Voor deze afstand", r.pos == null ? "niet in het klassement" : r.pos === 1 ? "1e in het klassement" : `${r.pos}e, ${fmtTime(r.gap!, 2)} s achter`]);
  if (r.needLead != null) lines.push([k > 0 ? "Nodig voor de leiding" : "Te kloppen tijd", <b key="n">{fmtTime(r.needLead, 2)}</b>]);
  if (r.needPodium != null && k > 0) lines.push(["Nodig voor plek 3", fmtTime(r.needPodium, 2)]);
  if (r.pb != null) lines.push(["PR", <>{fmtTime(r.pb, 2)}{race && <span className="text-ink-2"> {race.city} {new Date(race.date).getFullYear()}</span>}{f != null && f > 1.001 && <span className="block text-xs text-ink-2">≈ {fmtTime(r.pb * f, 1)} op deze baan</span>}</>]);
  if (r.form != null) lines.push(["Vorm dit toernooi", <span key="f" className={r.form < 0 ? "font-semibold text-good" : ""}>{Math.abs(r.form * 100).toFixed(1)}% {r.form < 0 ? "sneller" : "langzamer"} dan PR (omgerekend)</span>]);
  if (r.win != null) lines.push([done ? "Winkans vooraf" : "Winkans", r.win > 0 && r.win < 0.01 ? "<1%" : r.win < 1 && r.win > 0.99 ? ">99%" : `${Math.round(r.win * 100)}%`]);
  return (
    <div className="relative rounded-lg bg-surface-2 p-3 pl-6">
      <span aria-hidden className="absolute inset-y-3 left-2.5 w-1.5 rounded-full ring-1 ring-ink-2/40" style={{ background: r.lane === "I" ? "var(--lane-in)" : r.lane === "O" ? "var(--lane-out)" : "transparent" }} />
      <div className="flex items-baseline gap-2"><span className="min-w-0 truncate text-xl font-bold [font-stretch:88%]">{r.name}</span><span className="ml-auto shrink-0 text-xs text-ink-2">{laneLabel(r.lane)}</span></div>
      {now && (
        <div className="tabular mt-0.5 flex flex-wrap items-baseline gap-x-3">
          <span className="text-4xl font-bold">{fmtTime(now.passage, 2)}</span>
          <span className="text-sm text-ink-2">ronde {now.lap} van {laps}</span>
          {now.virtual != null && ride?.lead && <p className="w-full text-sm"><b className={now.virtual <= 0 ? "text-good" : ""}>{signed(now.virtual)} s</b> <span className="text-ink-2">in het klassement t.o.v. {initials(ride.lead)} op dit punt</span></p>}
          {now.needLead != null && now.passage != null && laps > now.lap && <p className="w-full text-sm text-ink-2">Voor de leiding nog {laps - now.lap}× <b className="text-ink">{((now.needLead - now.passage) / (laps - now.lap)).toFixed(1)}</b></p>}
        </div>
      )}
      {done && <div className="tabular mt-0.5 text-4xl font-bold">{r.res.time && fmtTime(Math.floor(timeOf(r) * 100 + 1e-6) / 100, 2)}{r.res.rank != null && <span className="ml-2 text-sm font-normal text-ink-2">{r.res.rank}e op deze afstand</span>}</div>}
      {(live.length > 0 || facts.length > 0) && (
        <ul className="tabular mt-2 grid gap-1 text-sm">
          {live.map((t) => <li key={t} className="border-l-2 border-good pl-2">{t}</li>)}
          {facts.map((x) => <li key={x.text} className={cn("border-l-2 pl-2", x.w >= 7 ? "border-accent" : "border-line")}>{x.text}</li>)}
        </ul>
      )}
      <dl className={cn("tabular mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm", solo && "@2xl:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] @2xl:gap-x-6")}>
        {lines.map(([a, b]) => <div key={a} className="contents"><dt className="text-ink-2">{a}</dt><dd className="text-right">{b}</dd></div>)}
      </dl>
    </div>
  );
}
const timeOf = (r: Brief) => r.res.time!.split(":").reduce((s, p) => s * 60 + Number(p), 0);

function Versus({ stages, k, a, b, open }: { stages: Stage[]; k: number; a: Brief; b: Brief; open: boolean }) {
  if (k === 0) return null;
  const [x, y] = headToHead(stages, k, a.nr, b.nr);
  if (!x && !y) return null;
  const [lead, chase] = (a.gap ?? 1e9) <= (b.gap ?? 1e9) ? [a, b] : [b, a];
  const d = a.gap != null && b.gap != null ? Math.abs(a.gap - b.gap) : null;
  return (
    <p className="tabular mt-3 text-sm">
      Onderling dit toernooi: <b>{initials(a.name)} {x}–{y} {initials(b.name)}</b>.
      {d != null && d > 0.005 && ` ${initials(chase.name)} ${open ? "moet" : "moest"} ${fmtTime(d, 2)} s goedmaken om ${initials(lead.name)} in het klassement voorbij te gaan.`}
    </p>
  );
}
