import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";
import type { RaceModel } from "@/lib/hooks";
import { frontLead, gapByLap, lapTempo } from "@/lib/derive";
import { bib, fmtGap, fmtTime, kmh } from "@/lib/format";
import { Card, CardTitle } from "./ui";
import { GROUP_COLOR } from "./LiveView";
import { KopwerkCard } from "./KopwerkCard";

const axis = { stroke: "var(--text-2)", fontSize: 12, tickLine: false, axisLine: false } as const;
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

function Tip({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">{children}</div>;
}

export function AnalyseView({ m, followList, teamLabel = "Ploeg" }: { m: RaceModel; followList: number[]; teamLabel?: string }) {
  const cur = m.current!;
  const gapRows = cur.standings
    .filter((s) => s.lapsDown === 0)
    .map((s) => ({ ...s, label: `${bib(s.nr)} ${s.name.split(" ").slice(1).join(" ") || s.name}`, gapv: s.gap ?? 0, kind: m.groupOf.get(s.nr)?.kind ?? "achter" }));

  const lapRows = cur.standings
    .filter((s) => s.lastLap != null && (m.groupOf.get(s.nr)?.kind !== "gelost" || followList.includes(s.nr)))
    .map((s) => ({ pos: s.pos, lap: s.lastLap!, name: s.name, nr: s.nr, followed: followList.includes(s.nr) }));

  const tempo = lapTempo(m.history);
  const lead = frontLead(m.history);
  const tracked = followList.slice(0, 4);
  const gapSeries = gapByLap(m.history, tracked).filter((row) => tracked.some((nr) => row[`r${nr}`] != null));
  const lapsCaptured = gapSeries.length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-2">
      <Card className="@4xl:row-span-3">
        <CardTitle right={<Legend />}>Achterstand op de leider (zelfde ronde)</CardTitle>
        <div style={{ height: Math.max(260, gapRows.length * 20) }}>
          <ResponsiveContainer>
            <BarChart data={gapRows} layout="vertical" margin={{ left: 4, right: 16 }} barCategoryGap={2}>
              <CartesianGrid horizontal={false} stroke="var(--grid)" />
              <XAxis type="number" {...axis} tickFormatter={(v) => `+${v}s`} />
              <YAxis type="category" dataKey="label" width={140} {...axis} interval={0} tick={{ fontSize: 11, fill: "var(--text)" }} />
              <Tooltip
                cursor={{ fill: "var(--surface-2)" }}
                content={({ active, payload }) => {
                  const p = payload?.[0]?.payload as (typeof gapRows)[number] | undefined;
                  if (!active || !p) return null;
                  return <Tip><b>{p.pos}. {p.name}</b><br />{p.gap ? `${fmtGap(p.gap)} s` : "leider"} · {m.groupOf.get(p.nr)?.label}</Tip>;
                }}
              />
              <Bar dataKey="gapv" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {gapRows.map((r) => <Cell key={r.nr} fill={GROUP_COLOR[r.kind]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <KopwerkCard m={m} follow={new Set(followList)} teamLabel={teamLabel} />

      <Card>
        <CardTitle>Laatste rondetijd per positie</CardTitle>
        <div className="h-80">
          <ResponsiveContainer>
            <ScatterChart margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis type="number" dataKey="pos" name="Positie" {...axis} domain={[1, "dataMax"]} />
              <YAxis type="number" dataKey="lap" name="Ronde" {...axis} domain={["dataMin - 0.5", "dataMax + 0.5"]} tickFormatter={(v) => `${(+v).toFixed(1)}s`} width={48} />
              <ZAxis range={[70, 70]} />
              <Tooltip
                content={({ active, payload }) => {
                  const p = payload?.[0]?.payload as (typeof lapRows)[number] | undefined;
                  if (!active || !p) return null;
                  return <Tip><b>{p.pos}. {p.name}</b><br />{fmtTime(p.lap)} · {kmh(p.lap)?.toLocaleString("nl-NL", { maximumFractionDigits: 1 })} km/u</Tip>;
                }}
              />
              <Scatter data={lapRows} isAnimationActive={false}>
                {lapRows.map((r) => (
                  <Cell key={r.nr} fill={r.followed ? "var(--accent)" : "var(--series-1)"} stroke="var(--surface)" strokeWidth={2} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-xs text-ink-2">Lage punten = snelle ronde (vaak een demarrage of aansluiting). Oranje = gevolgde rijder.</p>
      </Card>

      <Card>
        <CardTitle>Achterstand per ronde · gevolgde rijders</CardTitle>
        {!tracked.length ? (
          <p className="text-sm text-ink-2">Volg tot vier rijders om hun verloop te zien.</p>
        ) : lapsCaptured < 3 ? (
          <p className="text-sm text-ink-2">
            Nog {3 - lapsCaptured} ronde(n) data nodig. De bron toont alleen de actuele stand; het verloop bouwt zich
            op zolang dit scherm live meekijkt ({lapsCaptured} ronde{lapsCaptured === 1 ? "" : "s"} vastgelegd).
          </p>
        ) : (
          <>
            <div className="h-64">
              <ResponsiveContainer>
                <LineChart data={gapSeries} margin={{ left: 0, right: 12, top: 8 }}>
                  <CartesianGrid stroke="var(--grid)" />
                  <XAxis dataKey="lap" {...axis} />
                  <YAxis {...axis} reversed tickFormatter={(v) => `+${v}s`} width={48} />
                  <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 }} labelFormatter={(l) => `Ronde ${l}`} formatter={(v) => (v == null ? "–" : `+${(+v).toFixed(2)} s`)} />
                  {tracked.map((nr, i) => (
                    <Line key={nr} dataKey={`r${nr}`} name={nameOf(m, nr)} stroke={SERIES[i]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs">
              {tracked.map((nr, i) => (
                <span key={nr} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: SERIES[i] }} />{nameOf(m, nr)}</span>
              ))}
            </div>
          </>
        )}
        {followList.length > 4 && <p className="mt-2 text-xs text-ink-2">Grafiek toont de eerste vier gevolgde rijders.</p>}
      </Card>
      <Card>
        <CardTitle>Tempo per ronde</CardTitle>
        {tempo.length < 3 ? (
          <NeedLaps n={tempo.length} />
        ) : (
          <>
            <div className="h-64">
              <ResponsiveContainer>
                <LineChart data={tempo} margin={{ left: 0, right: 12, top: 8 }}>
                  <CartesianGrid stroke="var(--grid)" />
                  <XAxis dataKey="lap" {...axis} />
                  <YAxis {...axis} domain={["dataMin - 0.5", "dataMax + 0.5"]} tickFormatter={(v) => `${(+v).toFixed(1)}s`} width={48} />
                  <Tooltip contentStyle={tipStyle} labelFormatter={(l) => `Ronde ${l}`} formatter={(v, n) => [`${(+v!).toFixed(2)} s · ${kmh(+v!)?.toLocaleString("nl-NL", { maximumFractionDigits: 1 })} km/u`, n === "snelste" ? "Snelste" : "Mediaan"]} />
                  <Line dataKey="mediaan" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line dataKey="snelste" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <SeriesKey items={[["Mediaan van het veld", SERIES[0]], ["Snelste rijder", SERIES[1]]]} />
            <p className="mt-1 text-xs text-ink-2">Dalende mediaan = het peloton versnelt. Snelste duikt weg = demarrage of uitlooppoging.</p>
          </>
        )}
      </Card>

      <Card>
        <CardTitle>Voorsprong eerste groep op peloton</CardTitle>
        {lead.length < 3 ? (
          <NeedLaps n={lead.length} />
        ) : (
          <>
            <div className="h-56">
              <ResponsiveContainer>
                <LineChart data={lead} margin={{ left: 0, right: 12, top: 8 }}>
                  <CartesianGrid stroke="var(--grid)" />
                  <XAxis dataKey="lap" {...axis} />
                  <YAxis {...axis} tickFormatter={(v) => `${v}s`} width={44} />
                  <Tooltip contentStyle={tipStyle} labelFormatter={(l) => `Ronde ${l}`} formatter={(v, _n, item) => [`${v} s${item.payload.kopgroep ? ` · ${item.payload.kopgroep} rijder(s) vooruit` : " · alles samen"}`, "Voorsprong"]} />
                  <Line type="stepAfter" dataKey="voorsprong" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-xs text-ink-2">Gat tussen de eerste passage en de kop van het peloton: de grootste groep achter de koplopers. Nul als het peloton zelf vooraan zit. De lijn stopt als er achter de kopgroep niemand meer rijdt. Een rondevoorsprong toont zich als ±30 s.</p>
          </>
        )}
      </Card>
    </div>
  );
}

const tipStyle = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 };

function NeedLaps({ n }: { n: number }) {
  return (
    <p className="text-sm text-ink-2">
      Nog {Math.max(0, 3 - n)} ronde(n) nodig ({n} vastgelegd). De bron toont alleen de actuele stand; dit verloop
      bouwt zich op zolang een scherm live meekijkt.
    </p>
  );
}

function SeriesKey({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-3 text-xs">
      {items.map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: c }} />{l}</span>)}
    </div>
  );
}

const nameOf = (m: RaceModel, nr: number) => m.current?.standings.find((s) => s.nr === nr)?.name ?? `#${nr}`;

function Legend() {
  const items: [string, string][] = [["Kop", GROUP_COLOR.kop], ["Achtervolging", GROUP_COLOR.achtervolging], ["Peloton", GROUP_COLOR.peloton], ["Achter", GROUP_COLOR.achter]];
  return (
    <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs text-ink-2">
      {items.map(([l, c]) => <span key={l} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}
    </div>
  );
}
