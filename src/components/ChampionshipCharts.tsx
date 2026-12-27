import { useMemo, useState } from "react";
import {
  CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";
import type { IsuResult } from "@/lib/isu";
import { skaterName } from "@/lib/isu";
import { isDone, type buildAllround, type Row, type Stage, type ToRide } from "@/lib/allround";
import { cn, parseTime } from "@/lib/format";
import { Card, CardTitle, Tabs } from "./ui";
import { short, signed, surname } from "./ChampionshipView";

type Model = ReturnType<typeof buildAllround>;
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
const mix = (color: string, share: number) => `color-mix(in oklab, ${color} ${Math.round(Math.max(0, Math.min(1, share)) * 60)}%, var(--surface))`;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const avg = (a: number[]) => (a.length ? sum(a) / a.length : null);

function Tip({ children }: { children: React.ReactNode }) {
  return <div className="tabular rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">{children}</div>;
}

/** Rit op het ijs: verschil met de klassementsleider per doorkomst. Onder nul = virtueel eerste. */
export function PairChart({ riding, lapCount, lead }: { riding: ToRide[]; lapCount: number; lead: string }) {
  const list = riding.filter((r) => r.virtualLaps.length > 0).slice(0, 2);
  if (!list.length || list.every((r) => r.virtualLaps.length < 2)) return null;
  const data = Array.from({ length: lapCount }, (_, i) => {
    const row: Record<string, number | null> = { lap: i + 1 };
    for (const r of list) row[`r${r.nr}`] = r.virtualLaps.find((l) => l.lap === i + 1)?.d ?? null;
    return row;
  });
  return (
    <div className="mt-3">
      <Legend items={list.map((r, i) => ({ name: surname(r.name), color: SERIES[i] }))} />
      <div className="h-44">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 16, top: 8 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="lap" {...axis} />
            <YAxis {...axis} reversed width={44} domain={[(v: number) => Math.min(0, v), (v: number) => Math.max(0, v)]} tickFormatter={(v) => `${v > 0 ? "+" : ""}${(+v).toFixed(1)}`} />
            <ReferenceLine y={0} stroke="var(--text-2)" strokeDasharray="4 4" />
            <Tooltip content={({ active, payload, label }) => active && payload?.length ? (
              <Tip><b>Doorkomst {label}</b>{payload.map((p) => {
                const r = list.find((x) => `r${x.nr}` === p.dataKey);
                return r && p.value != null ? <div key={r.nr}>{surname(r.name)}: {signed(Number(p.value))} s</div> : null;
              })}</Tip>) : null} />
            {list.map((r, i) => <Line key={r.nr} dataKey={`r${r.nr}`} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-ink-2">Stippellijn = {lead}, de klassementsleider. Boven de lijn is virtueel eerste, met de eerdere afstanden meegerekend.</p>
    </div>
  );
}

/** Analyse van een allround- of sprinttoernooi. */
export function ChampionshipAnalysis({ m, stages, pbs, follow }: {
  m: Model; stages: Stage[]; pbs: Map<number, Map<number, number>>; follow: number[];
}) {
  // Afstanden die helemaal klaar zijn; een halve afstand zou het verloop vertekenen
  const full = m.finished ? stages.length : m.k;
  const order = useMemo(() => [...m.rows].filter((r) => r.points.some((p) => p != null))
    .sort((a, b) => Math.min(b.done, full) - Math.min(a.done, full) || totalAt(a, Math.min(a.done, full)) - totalAt(b, Math.min(b.done, full)) || a.total - b.total), [m.rows, full]);

  // Vier vaste kleurplekken: weghalen van een rijder kleurt de andere niet om
  const [slots, setSlots] = useState<(number | null)[] | null>(null);
  const auto = [...new Set([...follow.filter((n) => order.some((r) => r.nr === n)), ...order.map((r) => r.nr)])].slice(0, 4);
  const sel: (number | null)[] = slots ?? [0, 1, 2, 3].map((i) => auto[i] ?? null);
  const colorOf = (nr: number) => { const i = sel.indexOf(nr); return i < 0 ? null : SERIES[i]; };
  const toggle = (nr: number) => {
    const s = [...sel], i = s.indexOf(nr);
    if (i >= 0) s[i] = null;
    else { const free = s.indexOf(null); s[free >= 0 ? free : 3] = nr; }
    setSlots(s);
  };

  if (!order.length) return <Card className="text-sm text-ink-2">De analyse vult zich zodra de eerste afstand gereden is.</Card>;
  const picked = sel.flatMap((nr) => { const r = order.find((x) => x.nr === nr); return r ? [r] : []; });
  const ctx = { stages, order, picked, colorOf, toggle };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card className="p-3!">
        <p className="mb-2 text-xs text-ink-2">Kies maximaal vier rijders; ze houden in alle grafieken dezelfde kleur. Een vijfde vervangt de laatste.</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {order.map((r) => {
            const c = colorOf(r.nr);
            return (
              <button key={r.nr} aria-pressed={!!c} onClick={() => toggle(r.nr)}
                className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm", c ? "border-transparent bg-surface-2 font-semibold" : "border-line text-ink-2 hover:text-ink")}>
                {c && <span className="size-2.5 rounded-full" style={{ background: c }} />}{surname(r.name)}
              </button>
            );
          })}
        </div>
      </Card>
      <Highlights stages={stages} order={order} pbs={pbs} full={full} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Progress {...ctx} full={full} />
        <Profile {...ctx} />
      </div>
      <Matrix {...ctx} pbs={pbs} />
      <Distance {...ctx} />
    </div>
  );
}

interface Ctx { stages: Stage[]; order: Row[]; picked: Row[]; colorOf: (nr: number) => string | null; toggle: (nr: number) => void }
const totalAt = (r: Row, n: number) => r.points.slice(0, n).reduce<number>((s, p) => s + (p ?? 0), 0);
const pbOf = (r: Row, s: Stage, pbs: Map<number, Map<number, number>>) => (r.skaterId != null ? pbs.get(s.nr)?.get(r.skaterId) ?? null : null);
/** Rondetijden zonder de kortere openingsronde */
const lapTimes = (r: IsuResult) => r.laps.filter((l) => l.number > 1).flatMap((l) => { const t = parseTime(l.time); return t && t > 15 ? [{ n: l.number, t }] : []; });
const slowdown = (r: IsuResult) => { const l = lapTimes(r); return l.length >= 2 ? l[l.length - 1].t - l[0].t : null; };

function Highlights({ stages, order, pbs, full }: { stages: Stage[]; order: Row[]; pbs: Map<number, Map<number, number>>; full: number }) {
  const tiles: { label: string; value: string; sub: string }[] = [];
  const laps = stages.flatMap((s) => s.results.filter(isDone).flatMap((r) => lapTimes(r).map((l) => ({ ...l, r, s }))));
  const fast = laps.sort((a, b) => a.t - b.t)[0];
  if (fast) tiles.push({ label: "Snelste ronde", value: `${fast.t.toFixed(2)} s`, sub: `${skaterName(fast.r)} · ${short(fast.s.name)}` });

  const long = [...stages].reverse().find((s) => (s.comp?.distance.distance ?? 0) >= 1500 && s.results.filter((r) => isDone(r) && slowdown(r) != null).length >= 3);
  const flat = long?.results.filter(isDone).flatMap((r) => { const d = slowdown(r); return d == null ? [] : [{ r, d }]; }).sort((a, b) => a.d - b.d)[0];
  if (flat && long) tiles.push({ label: `Minste verval ${short(long.name)}`, value: `${signed(flat.d)} s`, sub: `${skaterName(flat.r)} · eerste naar laatste volle ronde` });

  const ridden = order.flatMap((r) => stages.flatMap((s, i) => { const pb = pbOf(r, s, pbs), t = r.times[i]; return pb != null && t != null ? [{ r, s, d: Math.floor(t * 100 + 1e-6) / 100 - pb, pct: (t / pb - 1) * 100 }] : []; }));
  const prs = ridden.filter((x) => x.d < -0.004);
  if (ridden.length) {
    const top = [...prs].sort((a, b) => a.pct - b.pct)[0];
    tiles.push({ label: "Persoonlijke records", value: `${prs.length} van ${ridden.length}`, sub: top ? `Grootste sprong: ${top.r.name} ${signed(top.d)} s (${short(top.s.name)})` : "Nog niemand onder zijn PR" });
  }
  if (full >= 2) {
    // Alleen wie ook de laatste afstand reed; anders "stijgt" iedereen als de rest niet geplaatst is
    const rank = (n: number) => new Map(order.filter((r) => r.done >= full).sort((a, b) => totalAt(a, n) - totalAt(b, n)).map((r, i) => [r.nr, i + 1]));
    const a = rank(full - 1), b = rank(full);
    const up = order.flatMap((r) => (a.has(r.nr) && b.has(r.nr) ? [{ r, from: a.get(r.nr)!, to: b.get(r.nr)! }] : [])).sort((x, y) => (y.from - y.to) - (x.from - x.to))[0];
    if (up && up.from > up.to) tiles.push({ label: `Grootste stijger ${short(stages[full - 1].name)}`, value: `${up.from}e → ${up.to}e`, sub: up.r.name });
  }
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="p-3!">
          <div className="text-xs text-ink-2">{t.label}</div>
          <div className="tabular text-xl font-bold">{t.value}</div>
          <div className="text-xs text-ink-2">{t.sub}</div>
        </Card>
      ))}
    </div>
  );
}

/** Achterstand op de leider na elke voltooide afstand. */
function Progress({ stages, order, picked, colorOf, full }: Ctx & { full: number }) {
  if (full < 2) return (
    <Card><CardTitle>Verloop van het klassement</CardTitle><p className="text-sm text-ink-2">Zichtbaar zodra twee afstanden helemaal gereden zijn.</p></Card>
  );
  const data = stages.slice(0, full).map((s, i) => {
    const n = i + 1, best = Math.min(...order.filter((r) => r.done >= n).map((r) => totalAt(r, n)));
    const row: Record<string, number | string | null> = { name: short(s.name) };
    for (const r of order) row[`r${r.nr}`] = r.done >= n ? +(totalAt(r, n) - best).toFixed(3) : null;
    return row;
  });
  const maxPicked = Math.max(1, ...picked.flatMap((r) => data.map((d) => Number(d[`r${r.nr}`] ?? 0))));
  const max = Math.ceil(maxPicked * 1.25);
  const rest = order.filter((r) => !colorOf(r.nr));
  return (
    <Card>
      <CardTitle>Verloop van het klassement</CardTitle>
      <div className="h-72">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 20, top: 8 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="name" {...axis} padding={{ left: 16, right: 16 }} />
            <YAxis {...axis} reversed domain={[0, max]} allowDataOverflow padding={{ top: 8 }} width={40} tickFormatter={(v) => (+v ? `+${v}` : "1e")} />
            <Tooltip content={({ active, label, payload }) => active && payload?.length ? (
              <Tip><b>Na {label}</b>{picked.map((r) => { const v = payload[0].payload[`r${r.nr}`]; return v == null ? null : <div key={r.nr}>{surname(r.name)}: {v ? `+${v.toFixed(3)}` : "leider"}</div>; })}</Tip>) : null} />
            {rest.map((r) => <Line key={r.nr} dataKey={`r${r.nr}`} stroke="var(--border)" strokeWidth={1.5} connectNulls={false} dot={false} activeDot={false} isAnimationActive={false} />)}
            {picked.map((r) => <Line key={r.nr} dataKey={`r${r.nr}`} stroke={colorOf(r.nr)!} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={picked.map((r) => ({ name: surname(r.name), color: colorOf(r.nr)! }))} />
      <p className="mt-1 text-xs text-ink-2">Achterstand op de leider in punten (seconden per 500 m). Hoe hoger, hoe beter. Grijs = overige rijders{full < stages.length ? "; alleen volledig gereden afstanden tellen mee" : ""}.</p>
    </Card>
  );
}

/** Snelheid tegenover inhoud: kortste afstand(en) tegen langste. */
function Profile({ stages, order, picked, colorOf, toggle }: Ctx) {
  const dist = stages.map((s) => s.comp?.distance.distance ?? 0);
  const min = Math.min(...dist);
  // Eén lange afstand: die de meeste rijders reden. De slotafstand is vaak alleen voor de top 8.
  const count = (d: number) => order.filter((r) => dist.some((x, i) => x === d && r.points[i] != null)).length;
  const long = [...new Set(dist)].filter((d) => (Math.max(...dist) > 1500 ? d >= 3000 : d > min)).sort((a, b) => count(b) - count(a) || a - b)[0];
  const isLong = (d: number) => d === long;
  const pts = order.flatMap((r) => {
    const x = avg(r.points.flatMap((p, i) => (dist[i] === min && p != null ? [p] : [])));
    const y = avg(r.points.flatMap((p, i) => (isLong(dist[i]) && p != null ? [p] : [])));
    return x == null || y == null ? [] : [{ x, y, nr: r.nr, name: r.name }];
  });
  const longName = `${long} m`;
  return (
    <Card>
      <CardTitle>{long >= 3000 ? "Sprinter of stayer" : `${min} m tegenover ${long} m`}</CardTitle>
      {pts.length < 3 ? <p className="text-sm text-ink-2">Zichtbaar zodra drie rijders de {min} m én {longName} gereden hebben.</p> : (
        <>
          <div className="h-72">
            <ResponsiveContainer>
              <ScatterChart margin={{ left: 0, right: 24, top: 16, bottom: 16 }}>
                <CartesianGrid stroke="var(--grid)" />
                <XAxis type="number" dataKey="x" {...axis} reversed domain={["dataMin - 0.2", "dataMax + 0.2"]} tickFormatter={(v) => (+v).toFixed(1)} label={{ value: `${min} m →  sneller`, position: "insideBottom", offset: -10, fill: "var(--text-2)", fontSize: 12 }} />
                <YAxis type="number" dataKey="y" {...axis} reversed domain={["dataMin - 0.2", "dataMax + 0.2"]} tickFormatter={(v) => (+v).toFixed(1)} width={40} />
                <ZAxis range={[90, 90]} />
                <Tooltip content={({ active, payload }) => { const p = payload?.[0]?.payload as (typeof pts)[number] | undefined; return active && p ? <Tip><b>{p.name}</b><div>{min} m: {p.x.toFixed(3)}</div><div>{longName}: {p.y.toFixed(3)} per 500 m</div></Tip> : null; }} />
                <Scatter data={pts} isAnimationActive={false} onClick={(p: unknown) => { const nr = (p as { nr?: number; payload?: { nr: number } }).nr ?? (p as { payload?: { nr: number } }).payload?.nr; if (nr != null) toggle(nr); }}>
                  {pts.map((p) => <Cell key={p.nr} fill={colorOf(p.nr) ?? "var(--text-2)"} fillOpacity={colorOf(p.nr) ? 1 : 0.45} stroke="var(--surface)" strokeWidth={2} className="cursor-pointer" />)}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <Legend items={picked.map((r) => ({ name: surname(r.name), color: colorOf(r.nr)! }))} />
          <p className="mt-1 text-xs text-ink-2">Tijd per 500 m op beide assen. Rechts = snel op de {min} m, boven = sterk op de {longName}. Rechtsboven zit de complete rijder. Tik op een punt om te kiezen.</p>
        </>
      )}
    </Card>
  );
}

type Mode = "snelste" | "pr";
/** Rijder × afstand: verschil met de snelste of met het eigen PR. */
function Matrix({ stages, order, colorOf, toggle, pbs }: Ctx & { pbs: Map<number, Map<number, number>> }) {
  const [mode, setMode] = useState<Mode>("snelste");
  const cols = stages.map((s, i) => ({ s, i })).filter(({ i }) => order.some((r) => r.times[i] != null));
  const best = cols.map(({ i }) => Math.min(...order.flatMap((r) => (r.times[i] != null ? [r.times[i]!] : []))));
  const cells = order.map((r) => cols.map(({ s, i }, c) => {
    const t = r.times[i];
    if (t == null) return null;
    if (mode === "snelste") return { d: t - best[c], p: (t - best[c]) / s.factor };
    const pb = pbOf(r, s, pbs);
    return pb == null ? null : { d: Math.floor(t * 100 + 1e-6) / 100 - pb, p: (Math.floor(t * 100 + 1e-6) / 100 - pb) / s.factor };
  }));
  // Schaal op het 90e percentiel, zodat één uitschieter de rest niet wegdrukt
  const abs = cells.flat().flatMap((c) => (c ? [Math.abs(c.p)] : [])).sort((a, b) => a - b);
  const top = abs[Math.floor(abs.length * 0.9)] || 1;
  return (
    <Card className="p-0!">
      <div className="p-4 pb-2">
        <CardTitle>Waar wint of verliest een rijder tijd</CardTitle>
        <Tabs<Mode> value={mode} onChange={setMode} items={[{ value: "snelste", label: "T.o.v. snelste" }, { value: "pr", label: "T.o.v. eigen PR" }]} />
      </div>
      <div className="overflow-x-auto px-3 pb-2">
        <table className="tabular w-full border-separate border-spacing-0.5 text-sm">
          <thead className="text-xs text-ink-2"><tr><th className="text-left">Rijder</th>{cols.map(({ s }) => <th key={s.nr} className="px-2 py-1 text-right">{short(s.name)}</th>)}</tr></thead>
          <tbody>
            {order.map((r, i) => (
              <tr key={r.nr}>
                <NameCell r={r} color={colorOf(r.nr)} onClick={() => toggle(r.nr)} />
                {cells[i].map((c, j) => (
                  <td key={j} className="rounded px-2 py-1.5 text-right" style={c ? { background: mix(c.p < -0.0001 ? "var(--good)" : "var(--series-1)", Math.abs(c.p) / top) } : undefined}>
                    {c == null ? <span className="text-ink-2">–</span> : mode === "snelste" && c.d < 0.0005 ? <b>snelste</b> : <span className={c.d < 0 ? "font-semibold" : ""}>{signed(c.d)}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 pb-3 text-xs text-ink-2">
        Verschil in seconden op die afstand. De kleur is omgerekend per 500 m, dus afstanden zijn eerlijk te vergelijken: hoe donkerder blauw, hoe meer verlies.
        {mode === "pr" && " Groen met een min = nieuw PR. PR's komen vaak van snellere hooglandbanen."}
      </p>
    </Card>
  );
}

/** Eén afstand uitgediept: verschil per doorkomst en rondetijden. */
function Distance({ stages, order, picked, colorOf, toggle }: Ctx) {
  const avail = stages.filter((s) => s.results.some(isDone) && (s.comp?.distance.lapCount ?? 0) >= 3);
  const [nr, setNr] = useState<number | null>(null);
  const s = avail.find((x) => x.nr === nr) ?? avail.at(-1);
  if (!s) return null;
  const done = s.results.filter(isDone).sort((a, b) => (parseTime(a.time) ?? 0) - (parseTime(b.time) ?? 0));
  const ref = done[0];
  const lapCount = s.comp!.distance.lapCount;
  const pass = (r: IsuResult | undefined, n: number) => parseTime(r?.laps.find((l) => l.number === n)?.passageTime);
  const data = Array.from({ length: lapCount }, (_, i) => {
    const row: Record<string, number | null> = { lap: i + 1 };
    for (const p of picked) {
      const a = pass(done.find((r) => r.competitor.number === p.nr), i + 1), b = pass(ref, i + 1);
      row[`r${p.nr}`] = a != null && b != null ? +(a - b).toFixed(2) : null;
    }
    return row;
  });
  const shown = picked.filter((p) => done.some((r) => r.competitor.number === p.nr));
  const all = done.flatMap((r) => lapTimes(r).map((l) => l.t)).sort((a, b) => a - b);
  const lo = all[0] ?? 0, hi = all[Math.floor(all.length * 0.97)] ?? 1;
  const lapNrs = Array.from({ length: lapCount - 1 }, (_, i) => i + 2);
  return (
    <>
      {avail.length > 1 && (
        <div className="overflow-x-auto"><Tabs value={String(s.nr)} onChange={(v) => setNr(Number(v))} items={avail.map((x) => ({ value: String(x.nr), label: short(x.name) }))} /></div>
      )}
      <Card>
        <CardTitle>Verschil per doorkomst · {short(s.name)}</CardTitle>
        {shown.length ? (
          <>
            <div className="h-64">
              <ResponsiveContainer>
                <LineChart data={data} margin={{ left: 0, right: 16, top: 8 }}>
                  <CartesianGrid stroke="var(--grid)" vertical={false} />
                  <XAxis dataKey="lap" {...axis} />
                  <YAxis {...axis} reversed width={48} tickFormatter={(v) => `${v > 0 ? "+" : ""}${(+v).toFixed(1)}`} />
                  <ReferenceLine y={0} stroke="var(--text-2)" strokeDasharray="4 4" />
                  <Tooltip content={({ active, label, payload }) => active && payload?.length ? (
                    <Tip><b>Doorkomst {label}</b>{shown.map((r) => { const v = payload[0].payload[`r${r.nr}`]; return v == null ? null : <div key={r.nr}>{surname(r.name)}: {signed(v)} s</div>; })}</Tip>) : null} />
                  {shown.map((r) => <Line key={r.nr} dataKey={`r${r.nr}`} stroke={colorOf(r.nr)!} strokeWidth={2} dot={lapCount > 14 ? false : { r: 3 }} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <Legend items={shown.map((r) => ({ name: surname(r.name), color: colorOf(r.nr)! }))} />
            <p className="mt-1 text-xs text-ink-2">Stippellijn = {skaterName(ref)}, de snelste. Een lijn die stijgt, komt dichterbij; een lijn die daalt, verliest.</p>
          </>
        ) : <p className="text-sm text-ink-2">Geen van de gekozen rijders heeft deze afstand al gereden.</p>}
      </Card>
      <Card className="p-0!">
        <div className="p-4 pb-1"><CardTitle>Rondetijden · {short(s.name)}</CardTitle></div>
        <div className="overflow-x-auto px-3 pb-2">
          <table className="tabular w-full border-separate border-spacing-0.5 text-xs">
            <thead className="text-ink-2"><tr><th className="text-left">Rijder</th>{lapNrs.map((n) => <th key={n} className="px-1 py-1 text-right">{n}</th>)}<th className="px-2 text-right">Verval</th></tr></thead>
            <tbody>
              {done.map((r) => {
                const row = order.find((x) => x.nr === r.competitor.number);
                const l = new Map(lapTimes(r).map((x) => [x.n, x.t]));
                const v = slowdown(r);
                return row ? (
                  <tr key={r.id}>
                    <NameCell r={row} color={colorOf(row.nr)} onClick={() => toggle(row.nr)} />
                    {lapNrs.map((n) => { const t = l.get(n); return <td key={n} className="rounded px-1 py-1.5 text-right" style={t ? { background: mix("var(--series-1)", (t - lo) / (hi - lo || 1)) } : undefined}>{t ? t.toFixed(1) : "–"}</td>; })}
                    <td className="px-2 text-right font-semibold">{v == null ? "–" : signed(v, 1)}</td>
                  </tr>
                ) : null;
              })}
            </tbody>
          </table>
        </div>
        <p className="px-4 pb-3 text-xs text-ink-2">Volle ronden van 400 m, op volgorde van de uitslag. Donkerder = langzamer. Verval = laatste min eerste volle ronde.</p>
      </Card>
    </>
  );
}

function NameCell({ r, color, onClick }: { r: Row; color: string | null; onClick: () => void }) {
  return (
    <td className="sticky left-0 z-10 bg-surface pr-2">
      <button onClick={onClick} className={cn("flex max-w-[9rem] items-center gap-1.5 text-left text-sm sm:max-w-none", color ? "font-semibold" : "text-ink-2 hover:text-ink")}>
        <span className="size-2 shrink-0 rounded-full" style={{ background: color ?? "transparent" }} /><span className="truncate">{surname(r.name)}</span>
      </button>
    </td>
  );
}

function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {items.map((i) => <span key={i.name + i.color} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: i.color }} />{i.name}</span>)}
    </div>
  );
}
