import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import type { buildAllround, Course } from "@/lib/allround";
import { useSlots, useStored } from "@/lib/hooks";
import { usePaces } from "@/lib/prpace";
import type { Src } from "@/lib/isu";
import { PrPace } from "./PrPace";
import { cn, fmtTime } from "@/lib/format";
import { Button, Card, CardTitle, Tabs, Note } from "./ui";
import { short, signed, surname } from "./ChampionshipView";

type Model = ReturnType<typeof buildAllround>;
type Goal = "1e" | "3e";
const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
const LAYERS = { gereden: "Gereden", ijs: "Op het ijs", wacht: "Moet nog", nodig: "Nodig-lijnen", podium: "Podiumgrens", labels: "Namen", pr: "PR-schema" } as const;
type Layer = keyof typeof LAYERS;
const ON: Record<Layer, boolean> = { gereden: true, ijs: true, wacht: true, nodig: true, podium: true, labels: true, pr: true };
const trunc2 = (x: number) => Math.floor(x * 100 + 1e-6) / 100;

/** Wat een rijder nog moet doen om op `gap` seconden van de huidige leider te eindigen. */
function needOf(c: Course, m: Model, gap: number, lapCount: number) {
  if (c.state === "gereden" || !m.refRow) return null;
  const time = trunc2((m.refRow.total - c.prev) * m.cur.factor + gap);
  const left = c.points.length ? lapCount - c.points.at(-1)!.lap : 0;
  return { time, left, lap: c.state === "ijs" && c.passage != null && left > 0 ? (time - c.passage) / left : null };
}

/** Live-grafieken bij het klassement: verloop met benodigde lijn per rijder, en de stand op één as. */
export function LiveCharts({ m, follow, src, pbs }: { m: Model; follow: number[]; src: Src; pbs: Map<number, Map<number, number>> }) {
  const pace = usePaces(src, m.cur, pbs);
  const [layers, setLayers] = useStored<Record<Layer, boolean>>("sd-live-lagen", ON);
  const [goal, setGoal] = useStored<Goal>("sd-live-doel", "1e");
  // null = automatisch: rit op het ijs, volgende rit, top 3 en gevolgde rijders
  const [manual, setManual] = useState<number[] | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const on = (l: Layer) => layers[l] ?? true;
  const [layersOpen, setLayersOpen] = useState(false);
  const hidden = (Object.keys(LAYERS) as Layer[]).filter((l) => !on(l)).length;

  const lapCount = m.cur.comp?.distance.lapCount ?? 0;
  const ranked = m.courses.filter((c) => c.state === "gereden").sort((a, b) => a.now! - b.now!);
  const waiting = m.courses.filter((c) => c.state === "wacht").sort((a, b) => (a.pair ?? 999) - (b.pair ?? 999));
  const riding = m.courses.filter((c) => c.state === "ijs");
  const auto = [...new Set([
    ...riding, ...ranked.slice(0, 3), ...(riding.length ? [] : waiting.filter((c) => c.pair === waiting[0].pair)), ...m.courses.filter((c) => follow.includes(c.nr)),
  ].map((c) => c.nr))];
  const sel = manual ?? auto;
  const slots = useSlots(sel, 8);

  if (!m.refRow || !m.courses.length) return m.finished ? null : (
    <Card><CardTitle>Race om de koppositie, {short(m.cur.name)}</CardTitle>
      <p className="text-sm text-ink-2">Start zodra de eerste rijder de {m.cur.name} heeft gereden. Tot dan is er geen tijd om tegen af te zetten.</p></Card>
  );

  const toggle = (nr: number) => { setFocus(null); setManual(sel.includes(nr) ? sel.filter((x) => x !== nr) : [...sel, nr]); };
  const gap = goal === "3e" && m.podiumGap != null ? m.podiumGap : 0;
  const visible = m.courses.filter((c) => on(c.state));
  const ctx = { m, lapCount, gap, goal, on, slots, focus, toggle };
  const presets: [string, () => number[] | null, boolean][] = [
    ["Automatisch", () => null, manual == null],
    ["Top 8", () => ranked.slice(0, 8).map((c) => c.nr), false],
    ["Moet nog", () => [...riding, ...waiting].map((c) => c.nr), false],
    ["Iedereen", () => m.courses.map((c) => c.nr), sel.length === m.courses.length],
    ["Niemand", () => [], sel.length === 0],
  ];

  return (
    <Card>
      <CardTitle>{m.finished ? "Slotafstand" : "Race om de koppositie"}, {short(m.cur.name)}</CardTitle>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!m.finished && m.podiumGap != null && <Tabs<Goal> value={goal} onChange={setGoal} items={[{ value: "1e", label: "Doel: 1e" }, { value: "3e", label: "Doel: podium" }]} />}
        <Button variant="outline" className="h-9" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}><SlidersHorizontal className="size-4" />Weergave{hidden > 0 && ` (${hidden} uit)`}</Button>
        {layersOpen && (Object.keys(LAYERS) as Layer[]).filter((l) => !m.finished || l === "podium" || l === "labels" || l === "pr").map((l) => (
          <button key={l} aria-pressed={on(l)} onClick={() => setLayers({ ...ON, ...layers, [l]: !on(l) })}
            className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm", on(l) ? "border-transparent bg-surface-2" : "border-line text-ink-2")}>
            {on(l) ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}{LAYERS[l]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold">Verschil met {surname(m.refRow.name)} per doorkomst</h3>
          <CourseChart {...ctx} list={visible.filter((c) => sel.includes(c.nr))} />
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            {presets.map(([label, get, active]) => (
              <button key={label} onClick={() => { setFocus(null); setManual(get()); }} className={cn("h-8 rounded-lg border px-2.5", active ? "border-accent font-semibold" : "border-line text-ink-2 hover:text-ink")}>{label}</button>
            ))}
          </div>
          <Chips list={visible.filter((c) => sel.includes(c.nr))} {...ctx} setFocus={setFocus} />
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold">Iedereen op één as</h3>
          <Ladder {...ctx} list={visible} />
        </div>
      </div>
      {on("pr") && (
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold">Rit tegen eigen PR-schema</h3>
          <PrPace {...pace} lapCount={lapCount} focus={focus}
            riders={visible.filter((c) => sel.includes(c.nr) && c.state !== "wacht").map((c) => ({ nr: c.nr, name: surname(c.name), riding: c.state === "ijs", color: slots.get(c.nr)!.color, ring: slots.get(c.nr)!.ring }))} />
        </div>
      )}
    </Card>
  );
}

interface Ctx {
  m: Model; lapCount: number; gap: number; goal: Goal; on: (l: Layer) => boolean;
  slots: Map<number, { color: string; ring: boolean }>; focus: number | null; toggle: (nr: number) => void;
}

const H = 340, TOP = 12, BOTTOM = 30;

function CourseChart({ m, lapCount, gap, on, slots, focus, list }: Ctx & { list: Course[] }) {
  if (!list.length) return <p className="grid h-40 place-items-center rounded-xl bg-surface-2 px-4 text-center text-sm text-ink-2">Geen rijders gekozen. Kies hieronder een groep, of tik op een naam in de lijst.</p>;
  const need = (c: Course) => on("nodig") && c.state !== "gereden";
  const podium = on("podium") && m.podiumGap != null ? m.podiumGap : null;
  const data = Array.from({ length: lapCount + 1 }, (_, lap) => {
    const row: Record<string, number | null> = { lap };
    for (const c of list) {
      row[`r${c.nr}`] = lap === 0 ? c.start : c.points.find((p) => p.lap === lap)?.d ?? null;
      if (need(c)) {
        const from = c.points.at(-1) ?? { lap: 0, d: c.start };
        row[`n${c.nr}`] = lap < from.lap ? null : from.d + ((gap - from.d) * (lap - from.lap)) / (lapCount - from.lap || 1);
      }
    }
    return row;
  });
  const vals = list.flatMap((c) => [c.start, ...c.points.map((p) => p.d)]).concat(0, gap, podium ?? 0);
  const pad = (Math.max(...vals) - Math.min(...vals)) * 0.04 || 0.5;
  const lo = Math.min(...vals) - pad, hi = Math.max(...vals) + pad;
  const yOf = (d: number) => TOP + ((d - lo) / (hi - lo)) * (H - TOP - BOTTOM);
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= 7) ?? 100;
  const ticks = Array.from({ length: Math.floor(hi / step) - Math.ceil(lo / step) + 1 }, (_, i) => +((Math.ceil(lo / step) + i) * step).toFixed(1));

  // Namen rechts naast de lijn, uit elkaar geschoven waar ze zouden overlappen
  const ends = list.map((c) => { const p = c.points.at(-1); return { c, y: yOf(need(c) ? gap : p?.d ?? c.start), own: p?.d ?? c.start }; })
    .sort((a, b) => a.y - b.y || a.own - b.own);
  const lh = Math.min(15, (H - TOP) / Math.max(1, ends.length));
  const ys: number[] = [];
  ends.forEach((e, i) => { ys[i] = Math.max(e.y, i ? ys[i - 1] + lh : 8); });
  for (let i = ys.length - 1, max = H - 6; i >= 0; i--) { ys[i] = Math.min(ys[i], max); max = ys[i] - lh; }
  const dim = (c: Course) => (focus != null && focus !== c.nr ? 0.15 : 1);

  return (
    <div className="flex">
      <div className="min-w-0 flex-1" style={{ height: H }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 6, top: TOP, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="lap" type="number" domain={[0, lapCount]} ticks={Array.from({ length: lapCount + 1 }, (_, i) => i).filter((i) => lapCount <= 13 || i % 5 === 0)} height={BOTTOM} {...axis} tickFormatter={(v) => (+v ? String(v) : "start")} interval="preserveStartEnd" />
            <YAxis {...axis} reversed width={42} domain={[lo, hi]} ticks={ticks} tickFormatter={(v) => (+v === 0 ? "1e" : `${v > 0 ? "+" : "−"}${Math.abs(+v)}`)} />
            <ReferenceLine y={0} stroke="var(--text)" strokeWidth={1.5} />
            {podium != null && podium > 0 && <ReferenceLine y={podium} stroke="var(--text-2)" strokeDasharray="2 4" label={{ value: "podium", position: "insideBottomLeft", fill: "var(--text-2)", fontSize: 11 }} />}
            <Tooltip content={({ active, label, payload }) => {
              const row = active ? (payload?.[0]?.payload as Record<string, number | null> | undefined) : undefined;
              if (!row) return null;
              const lines = list.flatMap((c) => { const a = row[`r${c.nr}`], n = row[`n${c.nr}`]; return a == null && n == null ? [] : [{ c, v: (a ?? n)!, plan: a == null }]; }).sort((a, b) => a.v - b.v);
              return (
                <div className="tabular rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
                  <b>{+label! ? `Doorkomst ${label}` : "Bij de start"}</b>
                  {lines.map(({ c, v, plan }) => <div key={c.nr} className={cn("flex items-center gap-1.5", plan && "text-ink-2")}><Dot s={slots.get(c.nr)} />{surname(c.name)} {signed(v)}{plan && " nodig"}</div>)}
                </div>
              );
            }} />
            {list.filter(need).map((c) => <Line key={`n${c.nr}`} dataKey={`n${c.nr}`} stroke={slots.get(c.nr)?.color} strokeOpacity={dim(c)} strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} />)}
            {list.map((c) => {
              const s = slots.get(c.nr);
              return <Line key={`r${c.nr}`} dataKey={`r${c.nr}`} stroke={s?.color} strokeOpacity={dim(c)} strokeWidth={c.state === "ijs" ? 3.5 : 2}
                dot={lapCount > 14 && c.state === "gereden" ? false : { r: c.state === "ijs" ? 4 : 2.5, fill: s?.ring ? "var(--surface)" : s?.color, stroke: s?.color, strokeWidth: 1.5, strokeDasharray: "0", opacity: dim(c) }}
                activeDot={{ r: 5 }} isAnimationActive={false} />;
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {on("labels") && (
        <svg width={104} height={H} className="shrink-0" aria-hidden>
          {ends.map((e, i) => (
            <g key={e.c.nr} opacity={dim(e.c)}>
              <line x1={0} y1={e.y} x2={9} y2={ys[i]} stroke={slots.get(e.c.nr)?.color} strokeWidth={1.5} />
              <text x={12} y={ys[i] + 3.5} fontSize={Math.min(11.5, lh - 0.5)} fill="var(--text)" fontWeight={e.c.state === "ijs" ? 700 : 400}>{clip(surname(e.c.name), 16)}</text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
function Dot({ s }: { s?: { color: string; ring: boolean } }) {
  return <span className="block size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: s?.color ?? "var(--border)", background: s && !s.ring ? s.color : "transparent" }} />;
}

/** Per gekozen rijder: waar hij staat en wat er nog nodig is. Tikken licht de lijn uit. */
function Chips({ list, m, gap, goal, lapCount, slots, focus, setFocus, toggle }: Ctx & { list: Course[]; setFocus: (n: number | null) => void }) {
  const order = { ijs: 0, wacht: 1, gereden: 2 };
  const doel = goal === "1e" ? "1e" : "podium";
  const [all, setAll] = useState(false);
  const sorted = [...list].sort((a, b) => order[a.state] - order[b.state] || (a.state === "wacht" ? (a.pair ?? 0) - (b.pair ?? 0) : a.now! - b.now!));
  return (<>
    <ul className="mt-2 grid gap-1.5 @lg:grid-cols-2">
      {(all ? sorted : sorted.slice(0, 8)).map((c) => {
        const n = needOf(c, m, gap, lapCount);
        return (
          <li key={c.nr} className={cn("flex items-start gap-1 rounded-xl bg-surface-2 text-sm", focus === c.nr && "outline-2 outline-accent")}>
            <button className="flex min-w-0 flex-1 items-start gap-2 py-2 pl-3 text-left" aria-pressed={focus === c.nr} onClick={() => setFocus(focus === c.nr ? null : c.nr)}>
              <span className="pt-1"><Dot s={slots.get(c.nr)} /></span>
              <span className="tabular min-w-0">
                <span className="block truncate font-semibold">{surname(c.name)} <span className="font-normal text-ink-2">{c.state === "ijs" ? "op het ijs" : c.state === "wacht" ? `rit ${c.pair ?? "–"}` : ""}</span></span>
                <span className="block text-xs text-ink-2">
                  {c.state === "gereden" ? (c.nr === m.refRow!.nr ? "leider" : `${signed(c.now!)} s van de leider`)
                    : n?.lap != null ? <>{doel}: nog {n.left}× <b className={c.lastLap != null && n.lap >= c.lastLap ? "text-good" : "text-ink"}>{n.lap.toFixed(1)}</b>{c.lastLap != null && `, laatste ronde ${c.lastLap.toFixed(1)}`}</>
                      : n ? <>{doel}: <b className="text-ink">{fmtTime(n.time, 2)}</b>{c.pb != null && `, PR ${fmtTime(c.pb, 2)}`}</> : null}
                </span>
              </span>
            </button>
            <button aria-label={`${c.name} uit de grafiek`} onClick={() => toggle(c.nr)} className="grid size-9 place-items-center text-ink-2 hover:text-ink">×</button>
          </li>
        );
      })}
    </ul>
    {sorted.length > 8 && <button onClick={() => setAll(!all)} className="mt-2 h-9 text-sm text-ink-2 underline hover:text-ink">{all ? "Minder tonen" : `Nog ${sorted.length - 8} rijders tonen`}</button>}
  </>);
}

/** Alle rijders op één as: gevuld = gereden, groen = nu op het ijs, open = als hij zijn PR rijdt. */
function Ladder({ m, gap, on, slots, toggle, list, lapCount, goal }: Ctx & { list: Course[] }) {
  const rows = list.filter((c) => c.now != null).sort((a, b) => a.now! - b.now!);
  const without = list.filter((c) => c.now == null);
  if (!rows.length) return <p className="text-sm text-ink-2">Alle lagen staan uit.</p>;
  const abs = rows.map((c) => c.now!);
  const podium = on("podium") ? m.podiumGap : null;
  // Eén uitschieter mag de kop van het klassement niet platdrukken
  const cap = Math.max(abs[Math.floor((abs.length - 1) * 0.8)], podium ?? 0, 1) * 1.05;
  const lo = Math.min(0, abs[0]), span = cap - lo;
  const x = (v: number) => ((Math.min(v, cap) - lo) / span) * 100;
  let pos = 0;
  return (
    <div>
      <ol className="relative">
        {rows.map((c) => {
          const n = needOf(c, m, gap, lapCount);
          const s = slots.get(c.nr);
          if (c.state === "gereden") pos++;
          return (
            <li key={c.nr}>
              <button onClick={() => toggle(c.nr)} aria-pressed={!!s} className="tabular grid w-full grid-cols-[1.4rem_7.2rem_minmax(0,1fr)_4.4rem] items-center gap-1.5 rounded-md py-0.5 text-left text-xs hover:bg-surface-2">
                <span className="text-right font-semibold text-ink-2">{c.state === "gereden" ? pos : c.state === "ijs" ? <span className="inline-block size-2 animate-pulse rounded-full bg-good" /> : "·"}</span>
                <span className="flex min-w-0 items-center gap-1.5"><Dot s={s} /><span className={cn("truncate", c.state === "wacht" ? "text-ink-2" : "font-medium")}>{surname(c.name)}</span></span>
                <span className="relative block h-5">
                  <span className="absolute inset-y-0 w-px bg-ink" style={{ left: `${x(0)}%` }} />
                  {podium != null && podium > 0 && <span className="absolute inset-y-0 border-l border-dashed border-ink-2" style={{ left: `${x(podium)}%` }} />}
                  <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
                    style={{ left: `${Math.min(x(0), x(c.now!))}%`, width: `${Math.abs(x(c.now!) - x(0))}%`, background: c.state === "ijs" ? "var(--good)" : c.state === "gereden" ? "var(--text-2)" : "transparent", border: c.state === "wacht" ? "1px dashed var(--text-2)" : undefined }} />
                  <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                    style={{ left: `${x(c.now!)}%`, borderColor: c.state === "ijs" ? "var(--good)" : "var(--text-2)", background: c.state === "wacht" ? "var(--surface)" : c.state === "ijs" ? "var(--good)" : "var(--text-2)" }} />
                </span>
                <span className="text-right">
                  <span className={cn("block font-semibold", c.now! < 0 && "text-good")}>{c.nr === m.refRow!.nr ? "leider" : signed(c.now!, 1)}{c.now! > cap && " ›"}</span>
                  {n && <span className="block text-[11px] text-ink-2">{fmtTime(n.time, 1)}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <Note>
        Seconden achter de leider op de {short(m.cur.name)}, eerdere afstanden meegerekend.
        {!m.finished && <> Open rondje = waar een rijder uitkomt als hij zijn PR rijdt. Kleine tijd = nodig voor {goal === "1e" ? "de leiding" : "het podium"}.</>}
        {" "}Tik op een naam om hem in de grafiek te zetten.
        {without.length > 0 && ` Zonder PR: ${without.map((c) => surname(c.name)).join(", ")}.`}
      </Note>
    </div>
  );
}
