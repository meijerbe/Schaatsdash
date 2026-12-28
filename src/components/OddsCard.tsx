import { useContext, useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Stage } from "@/lib/allround";
import type { PrBest } from "@/lib/isu";
import { useSlots } from "@/lib/hooks";
import { RinkAltitude } from "@/lib/prpace";
import { buildOddsInput, checkpoints, odds, type Checkpoint, type Odds, type OddsInput } from "@/lib/odds";
import { cn } from "@/lib/format";
import { Card, CardTitle, Tabs } from "./ui";
import { short, surname } from "./ChampionshipView";

const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
type What = "win" | "podium";
interface Moment { at: Checkpoint; o: Map<number, Odds> }
const pct = (p: number) => (p === 0 ? "0%" : p === 1 ? "100%" : p < 0.01 ? "<1%" : p > 0.99 ? ">99%" : `${Math.round(p * 100)}%`);

/** Rekent alle momenten uit in kleine stappen, zodat de pagina blijft reageren. Het nieuwste moment eerst. */
function useMoments(x: OddsInput | null): { list: Moment[]; done: boolean } {
  // Alleen opnieuw rekenen als er een uitslag, startlijst of PR bij komt; niet bij elke doorkomst
  const key = x ? JSON.stringify(x.riders.map((r) => [r.nr, r.base, r.xvar, r.time, r.pair, r.out])) : "";
  const [state, setState] = useState<{ key: string; list: Moment[]; done: boolean }>({ key: "", list: [], done: false });
  useEffect(() => {
    if (!x || !x.riders.length) return;
    const all = checkpoints(x), out: Moment[] = [];
    let t: ReturnType<typeof setTimeout>;
    const step = () => {
      const end = performance.now() + 40;
      while (all.length && performance.now() < end) { const at = all.pop()!; out.unshift({ at, o: odds(x, at) }); }
      // Tussendoor de oude grafiek laten staan
      if (!all.length || out.length <= 3) setState((s) => (all.length && s.done ? s : { key, list: [...out], done: !all.length }));
      if (all.length) t = setTimeout(step);
    };
    t = setTimeout(step);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Winkans en podiumkans na elke rit. */
export function OddsCard({ stages, pbs, bests, ready, finished, follow }: {
  stages: Stage[]; pbs: Map<number, Map<number, number>>; bests: Map<number, Map<string, PrBest>>; ready: boolean; finished: boolean; follow: number[];
}) {
  const altitude = useContext(RinkAltitude);
  const [what, setWhat] = useState<What>("win");
  const x = useMemo(() => (ready ? buildOddsInput(stages, pbs, bests, altitude) : null), [ready, stages, pbs, bests, altitude]);
  const { list, done } = useMoments(x);
  const now = list.at(-1);
  const names = useMemo(() => new Map(x?.riders.map((r) => [r.nr, surname(r.name)])), [x]);
  const peak = new Map([...(now?.o.keys() ?? [])].map((nr) => [nr, Math.max(...list.map((m) => m.o.get(nr)?.[what] ?? 0))]));
  const rank = now ? [...now.o].sort((a, b) => b[1][what] - a[1][what] || b[1].podium - a[1].podium) : [];
  // Lijnen: wie nu of op enig moment kans had, plus gevolgde rijders
  const shown = [...new Set([...follow.filter((n) => peak.has(n)), ...rank.filter(([, o]) => o[what] >= 0.02).map(([n]) => n), ...[...peak].sort((a, b) => b[1] - a[1]).filter(([, p]) => p >= 0.1).map(([n]) => n)])].slice(0, 8);
  const slots = useSlots(shown, 8);
  if (!x || x.riders.length < 3 || !now) return null;

  const where = (c: Checkpoint) => (c.pair === 0 ? (c.stage === 0 ? "Vóór de start" : `Startlijst ${short(stages[c.stage].name)}`) : `${short(stages[c.stage].name)}, na rit ${c.pair}`);
  const skated = (c: Checkpoint) => x.riders.filter((r) => c.pair > 0 && r.pair[c.stage] === c.pair).map((r) => names.get(r.nr)).join(" en ");
  const data = list.map((m, i) => ({ i, ...Object.fromEntries(shown.map((nr) => [`o${nr}`, (m.o.get(nr)?.[what] ?? 0) * 100])) }));
  const starts = stages.flatMap((s, k) => { const i = list.findIndex((m) => m.at.stage === k && m.at.pair > 0); return i < 0 ? [] : [{ i, name: short(s.name) }]; });
  // De rit die het meest veranderde
  const swing = list.slice(1).flatMap((m, i) => [...m.o].map(([nr, o]) => ({ nr, at: m.at, from: list[i].o.get(nr)?.[what] ?? 0, to: o[what] }))).filter((s) => s.at.pair > 0).sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))[0];

  return (
    <Card>
      <CardTitle right={<Tabs<What> value={what} onChange={setWhat} items={[{ value: "win", label: "Winst" }, { value: "podium", label: "Podium" }]} />}>{finished ? "Verloop van de kansen" : "Winkans"}</CardTitle>
      <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-6", !finished && list.length > 1 && "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]")}>
        {!finished && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">{where(now.at)}</h3>
            <ol className="tabular grid gap-1.5 text-sm">
              {rank.filter(([, o], i) => i < 8 && (i < 3 || o.podium >= 0.01)).map(([nr, o]) => (
                <li key={nr} className="grid grid-cols-[8.5rem_minmax(0,1fr)_3rem] items-center gap-2">
                  <span className="flex min-w-0 items-center gap-1.5"><span className="size-2.5 shrink-0 rounded-full" style={{ background: slots.get(nr)?.color ?? "var(--border)" }} /><span className="truncate">{names.get(nr)}</span></span>
                  <span className="h-3 rounded-full bg-surface-2"><span className="block h-3 rounded-full" style={{ width: `${Math.max(o[what] * 100, 0.5)}%`, background: slots.get(nr)?.color ?? "var(--text-2)" }} /></span>
                  <span className="text-right font-semibold">{pct(o[what])}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {list.length > 1 && (done ? (
          <div className="min-w-0">
            <div className="h-72">
              <ResponsiveContainer>
                <LineChart data={data} margin={{ left: 0, right: 12, top: 18 }}>
                  <CartesianGrid stroke="var(--grid)" vertical={false} />
                  {starts.map((s) => <ReferenceLine key={s.i} x={Math.max(0, s.i - 1)} stroke="var(--border)" label={{ value: s.name, position: "top", fill: "var(--text-2)", fontSize: 11, textAnchor: "start" }} />)}
                  <XAxis dataKey="i" type="number" domain={[0, list.length - 1]} tick={false} height={8} axisLine={false} tickLine={false} />
                  <YAxis {...axis} width={44} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} />
                  <Tooltip content={({ active, payload }) => {
                    const m = active ? list[(payload?.[0]?.payload as { i: number } | undefined)?.i ?? -1] : undefined;
                    return m ? (
                      <div className="tabular max-w-64 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
                        <b>{where(m.at)}</b>{skated(m.at) && <div className="text-ink-2">{skated(m.at)}</div>}
                        {[...m.o].sort((a, b) => b[1][what] - a[1][what]).filter(([, o]) => o[what] >= 0.01).slice(0, 6).map(([nr, o]) => (
                          <div key={nr} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: slots.get(nr)?.color ?? "var(--border)" }} />{names.get(nr)} {pct(o[what])}</div>
                        ))}
                      </div>) : null;
                  }} />
                  {shown.map((nr) => <Line key={nr} dataKey={`o${nr}`} stroke={slots.get(nr)?.color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {shown.map((nr) => <span key={nr} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: slots.get(nr)?.color }} />{names.get(nr)}</span>)}
            </div>
            {swing && Math.abs(swing.to - swing.from) >= 0.05 && (
              <p className="tabular mt-3 text-sm">Grootste omslag: <b>{where(swing.at)}</b> ({skated(swing.at)}). {names.get(swing.nr)} ging van {pct(swing.from)} naar {pct(swing.to)}.</p>
            )}
          </div>
        ) : <p className="text-sm text-ink-2">Verloop berekenen…</p>)}
      </div>
      <p className="mt-3 text-xs text-ink-2">
        Bijgewerkt na elke afgeronde rit. De rest van het toernooi wordt 4000 keer nagespeeld met het PR (omgerekend naar deze baan), de vorm tot nu toe en gewone spreiding. Vóór de start is de kans een grove schatting; na de eerste afstand wordt hij bruikbaar.{" "}
        <a href="#/winkans-check" className="underline hover:text-ink">Hoe goed klopt dit?</a>
      </p>
    </Card>
  );
}
