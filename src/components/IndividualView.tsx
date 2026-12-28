import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Star } from "lucide-react";
import type { IsuCompetition, IsuResult } from "@/lib/isu";
import { country, skaterName } from "@/lib/isu";
import { isDone, isRiding } from "@/lib/allround";
import { cn, fmtTime, parseTime } from "@/lib/format";
import { Card, CardTitle, Pill } from "./ui";
import { laneLabel } from "./ChampionshipView";

const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
const tipStyle = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 };

/**
 * Individuele afstand (ritten van twee): uitslag, virtueel klassement per ronde en rondeschema.
 * "Virtueel klassement" = positie na elke ronde over álle ritten heen (veld rank per ronde uit de ISU-data).
 */
export function IndividualView({ comp, results, pbs, follow, onToggleFollow }: {
  comp: IsuCompetition; results: IsuResult[]; pbs: Map<number, number> | null; follow: Set<number>; onToggleFollow: (nr: number) => void;
}) {
  const ranked = useMemo(
    () => [...results].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (a.startNumber ?? 999) - (b.startNumber ?? 999)),
    [results],
  );
  // Standaard de top-3; gevolgde rijders (max 4 lijnen) hebben voorrang
  const followed = ranked.filter((r) => follow.has(r.competitor.number));
  const [extra, setExtra] = useState<number[]>([]);
  const shown = [...new Map([...followed, ...ranked.filter((r) => extra.includes(r.competitor.number)), ...ranked.filter((r) => r.laps.length).slice(0, 3)].map((r) => [r.competitor.number, r])).values()].slice(0, 4);

  const laps = comp.distance.lapCount;
  const lapRows = Array.from({ length: laps }, (_, i) => {
    const row: Record<string, number | null> = { lap: i + 1 };
    for (const r of shown) {
      const l = r.laps.find((x) => x.number === i + 1);
      row[`rank${r.competitor.number}`] = l?.rank ?? null;
      row[`t${r.competitor.number}`] = l ? parseTime(l.time) : null;
    }
    return row;
  });
  const winner = ranked[0];
  const maxRank = Math.max(1, ...lapRows.flatMap((r) => shown.map((x) => r[`rank${x.competitor.number}`] ?? 1)));
  const isLong = laps >= 4;
  const riding = results.filter((r) => isRiding(r, laps)).sort((a, b) => (a.startLane ?? "").localeCompare(b.startLane ?? ""));
  const best = ranked.find((r) => isDone(r)) ?? null;
  const pbOf = (r: IsuResult) => (r.competitor.skater ? pbs?.get(r.competitor.skater.id) ?? null : null);
  const isPb = (r: IsuResult) => { const t = parseTime(r.time), p = pbOf(r); return isDone(r) && t != null && p != null && Math.floor(t * 100 + 1e-6) < Math.floor(p * 100 + 1e-6); };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 items-start @min-[760px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      {riding.length > 0 && (
        <Card className="border-good/50 @min-[760px]:col-span-2">
          <CardTitle right={<Pill tone="live">Rit {riding[0].startNumber}</Pill>}>Nu op het ijs</CardTitle>
          <div className="grid gap-3 @lg:grid-cols-2">
            {riding.map((r) => {
              const l = r.laps.at(-1)!;
              const p = parseTime(l.passageTime), b = parseTime(best?.laps.find((x) => x.number === l.number)?.passageTime);
              const d = p != null && b != null ? p - b : null;
              return (
                <div key={r.id} className="rounded-xl bg-surface-2 p-3">
                  <div className="flex items-baseline gap-2"><span className="truncate text-lg font-bold">{skaterName(r)}</span><span className="ml-auto text-xs text-ink-2">{laneLabel(r.startLane)}</span></div>
                  <div className="tabular mt-1 flex flex-wrap items-baseline gap-x-3">
                    <span className="text-2xl font-bold">{fmtTime(p, 2)}</span>
                    <span className="text-sm text-ink-2">ronde {l.number}/{laps} · laatste {l.time}</span>
                  </div>
                  {d != null && best && <p className="tabular mt-1 text-sm"><b className={d <= 0 ? "text-good" : ""}>{d < 0 ? "−" : "+"}{Math.abs(d).toFixed(2)} s</b> <span className="text-ink-2">t.o.v. {skaterName(best)} op dit punt</span></p>}
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <Card className="p-0! @min-[760px]:row-span-2">
        <div className="p-4 pb-2"><CardTitle>Uitslag</CardTitle></div>
        <div className="overflow-x-auto">
          <table className="tabular w-full text-sm">
            <thead className="text-left text-xs text-ink-2">
              <tr><th className="px-3 py-2" /><th className="px-2">Pl</th><th>Naam</th><th>Land</th><th>Rit</th><th className="text-right">Tijd</th><th className="px-3 text-right">Achter</th></tr>
            </thead>
            <tbody>
              {ranked.map((r) => {
                const nr = r.competitor.number;
                const f = follow.has(nr);
                return (
                  <tr key={r.id} className={cn("border-t border-line", f && "bg-accent/10")}>
                    <td className="px-3 py-2">
                      <button aria-label={f ? "Niet meer volgen" : "Volgen"} onClick={() => onToggleFollow(nr)} className={f ? "text-accent" : "text-ink-2 hover:text-ink"}>
                        <Star className={cn("size-4", f && "fill-current")} />
                      </button>
                    </td>
                    <td className="px-2">{r.rank ?? "–"}</td>
                    <td>
                      <button className="text-left font-medium hover:underline" onClick={() => setExtra((e) => (e.includes(nr) ? e.filter((x) => x !== nr) : [...e, nr]))}>
                        {skaterName(r)}
                      </button>
                    </td>
                    <td className="text-ink-2">{country(r)}</td>
                    <td className="text-ink-2">{r.startNumber ?? ""}{r.startLane ? ` ${r.startLane === "I" ? "bin" : "buit"}` : ""}</td>
                    <td className="text-right">{isPb(r) && <span className="mr-1 rounded bg-good/15 px-1 text-xs font-semibold text-good" title={`Oude PR ${fmtTime(pbOf(r), 2)}`}>PR</span>}{r.time ?? (r.status ? "DNF/DQ" : "–")}</td>
                    <td className="px-3 text-right text-ink-2">{r.timeBehind && r.timeBehind !== "0.000" ? `+${r.timeBehind}` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="p-3 text-xs text-ink-2">Tik op een naam om die rijder in de grafieken te zetten (max. 4 lijnen; gevolgde rijders eerst).</p>
      </Card>

      {isLong && (
        <Card>
          <CardTitle>Virtueel klassement per ronde</CardTitle>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={lapRows} margin={{ left: 0, right: 12, top: 8 }}>
                <CartesianGrid stroke="var(--grid)" />
                <XAxis dataKey="lap" {...axis} />
                <YAxis {...axis} reversed allowDecimals={false} domain={[1, maxRank]} ticks={rankTicks(maxRank)} width={28} />
                <Tooltip contentStyle={tipStyle} labelFormatter={(l) => `Na ronde ${l}`} formatter={(v, n) => [`${v}e`, nameOf(shown, n)]} />
                {shown.map((r, i) => (
                  <Line key={r.id} dataKey={`rank${r.competitor.number}`} name={`rank${r.competitor.number}`} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <Legend shown={shown} />
          <p className="mt-1 text-xs text-ink-2">Positie na elke ronde over alle ritten heen. Een stijgende lijn = sterker slot dan de concurrentie.</p>
        </Card>
      )}

      <Card>
        <CardTitle>Rondeschema</CardTitle>
        <div className="h-64">
          <ResponsiveContainer>
            <LineChart data={lapRows.slice(1)} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="lap" {...axis} />
              <YAxis {...axis} domain={["dataMin - 0.3", "dataMax + 0.3"]} tickFormatter={(v) => `${(+v).toFixed(1)}s`} width={48} />
              <Tooltip contentStyle={tipStyle} labelFormatter={(l) => `Ronde ${l}`} formatter={(v, n) => [`${(+v!).toFixed(2)} s`, nameOf(shown, n)]} />
              {shown.map((r, i) => (
                <Line key={r.id} dataKey={`t${r.competitor.number}`} name={`t${r.competitor.number}`} stroke={SERIES[i]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <Legend shown={shown} />
        <p className="mt-1 text-xs text-ink-2">
          Openingsronde weggelaten (kortere afstand vanaf de start).{winner?.time ? ` ${comp.isLive ? "Snelste tot nu toe" : "Winnaar"}: ${skaterName(winner)} in ${winner.time}.` : ""}
          {isLong && winner ? ` Gemiddelde ronde daarvan: ${fmtTime(avgLap(winner), 2)} s.` : ""}
        </p>
      </Card>
    </div>
  );
}

function rankTicks(max: number) {
  const step = max <= 8 ? 1 : max <= 16 ? 2 : 5;
  const out = [1];
  for (let v = step === 1 ? 2 : step; v <= max; v += step) out.push(v);
  return out;
}

function avgLap(r: IsuResult) {
  const t = r.laps.slice(1).map((l) => parseTime(l.time) ?? 0).filter(Boolean);
  return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
}

function nameOf(shown: IsuResult[], key: unknown) {
  const nr = Number(String(key).replace(/^\D+/, ""));
  const r = shown.find((x) => x.competitor.number === nr);
  return r ? skaterName(r) : String(key);
}

function Legend({ shown }: { shown: IsuResult[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-3 text-xs">
      {shown.map((r, i) => (
        <span key={r.id} className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4" style={{ background: SERIES[i] }} />{skaterName(r)} ({country(r)})
        </span>
      ))}
    </div>
  );
}
