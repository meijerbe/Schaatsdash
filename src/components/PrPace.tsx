import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Pace } from "@/lib/prpace";
import { cn, fmtTime } from "@/lib/format";
import { signed } from "./ChampionshipView";
import { LapProfile } from "./LapProfile";
import { Tabs, Note } from "./ui";

const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
export interface PaceRider { nr: number; name: string; color: string; ring: boolean; riding: boolean }

/** Verschil met het eigen PR-schema per doorkomst. Boven de lijn = sneller dan toen. */
export function PrPace({ riders, paces, lapCount, loading, failed, adj, setAdj, focus = null }: {
  riders: PaceRider[]; paces: Map<number, Pace>; lapCount: number; loading: boolean; failed: boolean; adj: boolean; setAdj: (v: boolean) => void; focus?: number | null;
}) {
  if (loading) return <p className="text-sm text-ink-2">PR-races opzoeken…</p>;
  const list = riders.flatMap((r) => { const p = paces.get(r.nr); return p?.diff.length ? [{ ...r, p }] : []; });
  if (!list.length) return <p className="text-sm text-ink-2">Geen van de gekozen rijders heeft hier al gereden met een bekend PR.</p>;
  const data = Array.from({ length: lapCount + 1 }, (_, lap) => {
    const row: Record<string, number | null> = { lap };
    for (const { nr, p } of list) row[`p${nr}`] = lap === 0 ? 0 : p.diff.find((x) => x.lap === lap)?.d ?? null;
    return row;
  });
  const sorted = [...list].sort((a, b) => Number(b.riding) - Number(a.riding) || a.p.diff.at(-1)!.d - b.p.diff.at(-1)!.d);
  const dim = (nr: number) => (focus != null && focus !== nr ? 0.15 : 1);
  const missing = riders.filter((r) => !paces.get(r.nr)).map((r) => r.name);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @5xl:grid-cols-2">
      <div className="min-w-0">
      {list.some((r) => r.p.factor != null && Math.abs(r.p.factor - 1) > 0.001) && (
        <div className="mb-2"><Tabs value={adj ? "adj" : "real"} onChange={(v) => setAdj(v === "adj")} items={[{ value: "real", label: "Echt PR" }, { value: "adj", label: "Omgerekend naar deze baan" }]} /></div>
      )}
      <div className="h-64">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 12, top: 8 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="lap" type="number" domain={[0, lapCount]} ticks={Array.from({ length: lapCount + 1 }, (_, i) => i).filter((i) => lapCount <= 13 || i % 5 === 0)} {...axis} tickFormatter={(v) => (+v ? String(v) : "start")} />
            <YAxis {...axis} reversed width={44} domain={[(v: number) => Math.min(-0.5, v), (v: number) => Math.max(0.5, v)]} tickFormatter={(v) => (Math.abs(+v) < 0.05 ? "PR" : `${v > 0 ? "+" : "−"}${Math.abs(+v).toFixed(1)}`)} />
            <ReferenceLine y={0} stroke="var(--text)" strokeWidth={1.5} />
            <Tooltip content={({ active, label, payload }) => {
              const row = active ? (payload?.[0]?.payload as Record<string, number | null> | undefined) : undefined;
              return row && +label! ? (
                <div className="tabular rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
                  <b>Doorkomst {label}</b>
                  {list.flatMap((r) => (row[`p${r.nr}`] == null ? [] : [{ r, d: row[`p${r.nr}`]! }])).sort((a, b) => a.d - b.d).map(({ r, d }) => <div key={r.nr}>{r.name} {signed(d)}</div>)}
                </div>) : null;
            }} />
            {list.map((r) => <Line key={r.nr} dataKey={`p${r.nr}`} stroke={r.color} strokeOpacity={dim(r.nr)} strokeWidth={r.riding ? 3.5 : 2}
              dot={lapCount > 14 ? false : { r: r.riding ? 4 : 2.5, fill: r.ring ? "var(--surface)" : r.color, stroke: r.color, opacity: dim(r.nr) }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 grid gap-1.5 @2xl:grid-cols-2">
        {sorted.map(({ p, ...r }) => {
          const d = p.diff.at(-1)!.d;
          return (
            <li key={r.nr} className="tabular flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <span className="mt-1.5 size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: r.color, background: r.ring ? "transparent" : r.color }} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.name}</span>
                <span className="block text-xs text-ink-2">
                  PR {fmtTime(p.pb, 2)}{p.race && ` · ${p.race.city} ${new Date(p.race.date).getFullYear()}${(p.race.altitude ?? 0) >= 1000 ? " (hoogland)" : ""}`}{!p.real && " · geschat schema"}
                </span>
                {p.factor != null && p.dAdj != null && Math.abs(p.factor - 1) > 0.001 && (
                  <span className="block text-xs text-ink-2">
                    Op deze baan ≈ {fmtTime(p.pb * p.factor, 1)}: <b className={p.dAdj < 0 ? "text-good" : "text-ink"}>{signed(p.dAdj, 1)}</b>
                    {adj && p.dReal != null && `, tegen het echte PR ${signed(p.dReal)}`}
                  </span>
                )}
                {p.needLap != null && (
                  <span className="block text-xs text-ink-2">
                    {adj && p.factor != null ? "Voor die tijd" : "Voor PR"} nog {p.left}× <b className="text-ink">{p.needLap.toFixed(1)}</b>{p.lastLap != null && `, laatste ronde ${p.lastLap.toFixed(1)} (${p.real ? "toen" : "schema"} nog ${p.planLap!.toFixed(1)})`}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right">
                <span className={cn("block font-semibold", d < 0 && "text-good")}>{signed(d)}{p.done && (p.dReal ?? 0) < 0 && " PR"}</span>
                {p.expected != null && <span className="block text-xs text-ink-2">koers {fmtTime(p.expected, 1)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <Note>
        Boven de lijn = sneller dan het eigen PR-schema op dat punt. Het schema bestaat uit de echte doorkomsten van de PR-race. "Geschat schema": die ronden zijn niet te vinden, dan is het PR verdeeld zoals vergelijkbare rijders hun race opbouwen.
        {" "}Omgerekend = schatting met het gemiddelde hoogte-effect van 2,1% per 1000 m; per rijder en per dag kan dat afwijken. Koers = eindtijd als de rit zo doorloopt.{failed && " Opzoeken van PR-races is mislukt, dus alle schema's zijn nu geschat."}
        {missing.length > 0 && ` Zonder schema: ${missing.join(", ")}.`}
      </Note>
      </div>
      <LapProfile riders={sorted} lapCount={lapCount} adj={adj} />
    </div>
  );
}
