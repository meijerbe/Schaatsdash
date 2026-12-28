import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Pace } from "@/lib/prpace";
import { cn, fmtTime } from "@/lib/format";
import { signed } from "./ChampionshipView";
import { Note } from "./ui";

const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
const laps = (p: (number | null)[]) => p.map((x, i) => (i && x != null && p[i - 1] != null ? x - p[i - 1]! : null));

/** Raceopbouw van één rijder: rondetijden van vandaag, van de PR-race en van vergelijkbare rijders. */
export function LapProfile({ riders, lapCount, adj }: { riders: { nr: number; name: string; color: string; riding: boolean; p: Pace }[]; lapCount: number; adj: boolean }) {
  const [nr, setNr] = useState<number | null>(null);
  if (lapCount < 3) return null;
  const r = riders.find((x) => x.nr === nr) ?? riders.find((x) => x.riding) ?? riders[0];
  const { p } = r;
  // Vergelijkbare rijders op dezelfde eindtijd gezet: dan zie je alleen het verschil in opbouw
  const total = p.done ? p.passages[lapCount - 1] ?? p.target : p.expected ?? p.target;
  const now = laps(p.passages), pb = p.real ? laps(p.schedule) : null, peer = p.peer ? laps(p.peer.map((s) => s * total)) : null;
  const at = p.diff.at(-1)!.lap;
  const data = Array.from({ length: lapCount - 1 }, (_, i) => ({
    lap: i + 2, now: now[i + 1] ?? null, pb: pb?.[i + 1] ?? null, peer: peer?.[i + 1] ?? null,
    need: p.needLap != null && i + 2 > at ? p.needLap : null,
  }));
  const pbName = adj && p.factor != null ? "PR-race, omgerekend" : "PR-race";
  const lines: { k: "peer" | "pb" | "need" | "now"; name: string; color: string; w: number; dash?: string }[] = [
    ...(peer ? [{ k: "peer" as const, name: "Vergelijkbare rijders", color: "var(--text-2)", w: 1.5, dash: "2 4" }] : []),
    ...(pb ? [{ k: "pb" as const, name: pbName, color: "var(--text)", w: 2, dash: "6 4" }] : []),
    ...(p.needLap != null ? [{ k: "need" as const, name: adj && p.factor != null ? "Nodig voor die tijd" : "Nodig voor PR", color: "var(--good)", w: 2, dash: "1 5" }] : []),
    { k: "now" as const, name: "Vandaag", color: r.color, w: 3 },
  ];
  // Waar zit het verschil: opening, eerste en tweede helft van de volle ronden
  const half = Math.ceil((lapCount + 1) / 2);
  const d = (l: number) => p.diff.find((x) => x.lap === l)?.d;
  const parts = [["Opening", d(1)], [`Ronde 2 t/m ${half}`, d(half) != null && d(1) != null ? d(half)! - d(1)! : null], [`Ronde ${half + 1} t/m ${lapCount}`, d(lapCount) != null && d(half) != null ? d(lapCount)! - d(half)! : null]] as const;
  return (
    <div className="border-t border-line pt-4 @5xl:border-t-0 @5xl:pt-0">
      <h3 className="mb-2 text-sm font-semibold">Raceopbouw · {r.name}</h3>
      {riders.length > 1 && (
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {riders.map((x) => (
            <button key={x.nr} aria-pressed={x.nr === r.nr} onClick={() => setNr(x.nr)} className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm", x.nr === r.nr ? "border-transparent bg-surface-2 font-semibold" : "border-line text-ink-2 hover:text-ink")}>
              <span className="size-2.5 rounded-full" style={{ background: x.color }} />{x.name}
            </button>
          ))}
        </div>
      )}
      <div className="h-64">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 12, top: 8 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="lap" type="number" domain={[2, lapCount]} ticks={data.map((x) => x.lap).filter((l) => lapCount <= 13 || l % 5 === 0)} {...axis} />
            <YAxis {...axis} reversed width={44} domain={[(v: number) => Math.floor((v - 0.1) * 5) / 5, (v: number) => Math.ceil((v + 0.1) * 5) / 5]} tickFormatter={(v) => (+v).toFixed(1)} />
            <Tooltip content={({ active, label, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
              return row ? (
                <div className="tabular rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
                  <b>Ronde {label}</b>{[...lines].reverse().map((l) => (row[l.k] == null ? null : <div key={l.k}>{l.name}: {row[l.k]!.toFixed(2)}</div>))}
                </div>) : null;
            }} />
            {lines.map((l) => <Line key={l.k} dataKey={l.k} stroke={l.color} strokeWidth={l.w} strokeDasharray={l.dash} strokeLinecap="round" dot={l.k === "now" && lapCount <= 14 ? { r: 3.5, fill: l.color, strokeWidth: 0 } : false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {[...lines].reverse().map((l) => <span key={l.k} className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><line x1="1" x2="21" y1="3" y2="3" stroke={l.color} strokeWidth={l.w} strokeDasharray={l.dash} strokeLinecap="round" /></svg>{l.name}</span>)}
      </div>
      <div className="tabular mt-3 grid grid-cols-3 gap-2 text-sm">
        {parts.map(([name, v]) => <div key={name} className="rounded-xl bg-surface-2 px-3 py-2"><span className="block text-xs text-ink-2">{name}</span><b className={v != null && v < 0 ? "text-good" : ""}>{v == null ? "–" : signed(v)}</b></div>)}
      </div>
      <Note>
        Tijd per volle ronde, hoger = sneller. De drie vakken tonen waar het verschil met {p.real ? pbName.replace("PR-race", "de PR-race") : "het geschatte schema"} ontstaat.
        {peer && ` Vergelijkbare rijders staan op dezelfde eindtijd (${fmtTime(total, 1)}), dus je ziet alleen hoe zij die tijd zouden opbouwen.`}
        {!pb && " De ronden van de PR-race zijn niet gevonden."}
      </Note>
    </div>
  );
}
