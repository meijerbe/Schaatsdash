import { useEffect, useMemo, useRef, useState } from "react";
import type { RaceModel } from "@/lib/hooks";
import type { Standing } from "@/lib/schema";
import { fmtGap } from "@/lib/format";
import { isOut } from "@/lib/derive";
import { Card, CardTitle } from "./ui";
import { GROUP_COLOR } from "./LiveView";

/**
 * Bovenaanzicht van een 400m-baan met de geschatte positie van elke rijder.
 *
 * De bron geeft alleen passagetijden op de finishlijn. Positie = (geschatte racetijd nu − laatste
 * passage) / verwachte rondetijd. De racetijd wordt geschat uit de laatst ontvangen passage plus de
 * verstreken tijd sinds die binnenkwam; de verwachte rondetijd is de laatste ronde van de rijder.
 * Een rijder die "te laat" is, wacht net vóór de finish op zijn volgende passage.
 */

// Geometrie: twee rechte stukken + twee bochten, samen 400 m (schematisch, niet op schaal van een echte ijsbaan)
const STRAIGHT = 112;
const R = (400 - 2 * STRAIGHT) / (2 * Math.PI); // ≈ 28 m
const LEN = 400;
/** Afstand van de finish tot het einde van het thuisrechte stuk (finish ligt kort voor de bocht) */
const FINISH_BEFORE_BEND = 20;

type Pt = { x: number; y: number };

/** Punt op de baan, s in meters vanaf de finish, tegen de klok in (zoals schaatsers rijden). */
function pointAt(s: number, lane = 0): Pt {
  const r = R + lane;
  let d = (((s + (STRAIGHT - FINISH_BEFORE_BEND)) % LEN) + LEN) % LEN; // vanaf begin thuisrechte stuk
  const half = STRAIGHT / 2;
  // Thuisrechte stuk (onderkant), naar rechts
  if (d < STRAIGHT) return { x: -half + d, y: r };
  d -= STRAIGHT;
  const bend = Math.PI * R;
  if (d < bend) { const a = Math.PI / 2 - d / R; return { x: half + r * Math.cos(a), y: r * Math.sin(a) }; }
  d -= bend;
  if (d < STRAIGHT) return { x: half - d, y: -r };
  d -= STRAIGHT;
  const a = -Math.PI / 2 - d / R;
  return { x: -half + r * Math.cos(a), y: r * Math.sin(a) };
}

function ovalPath(lane: number) {
  const r = R + lane, h = STRAIGHT / 2;
  return `M ${-h} ${r} L ${h} ${r} A ${r} ${r} 0 0 0 ${h} ${-r} L ${-h} ${-r} A ${r} ${r} 0 0 0 ${-h} ${r} Z`;
}

/** Geschatte racetijd (s): laatst geziene passage + verstreken wandklok sinds die binnenkwam. */
function useRaceClock(standings: Standing[] | undefined, frozen: boolean) {
  const anchor = useRef<{ race: number; wall: number } | null>(null);
  const latest = useMemo(() => Math.max(0, ...(standings ?? []).map((s) => s.time ?? 0)), [standings]);
  if (!anchor.current || latest > anchor.current.race || latest < anchor.current.race - 60) {
    anchor.current = { race: latest, wall: performance.now() };
  }
  const [, tick] = useState(0);
  useEffect(() => {
    if (frozen) return;
    const t = setInterval(() => tick((x) => x + 1), 100); // 10 fps volstaat en spaart batterij
    return () => clearInterval(t);
  }, [frozen]);
  return anchor.current.race + (frozen ? 0 : (performance.now() - anchor.current.wall) / 1000);
}

function useWidth<T extends Element>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function TrackView({ m, follow, live = true }: { m: RaceModel; follow: Set<number>; live?: boolean }) {
  const cur = m.current!;
  const [ref, px] = useWidth<SVGSVGElement>();
  const finished = cur.standings.length > 0 && cur.standings.every((s) => s.finished);
  const clock = useRaceClock(cur.standings, finished || !live);
  const avg = cur.stats.avgLap ?? 31;

  const riders = useMemo(() => {
    // Volgorde binnen een pakket bepaalt een kleine zijwaartse verschuiving zodat stippen niet samenvallen
    // Gelosten en uitstappers horen niet bij de koers; gevolgde rijders blijven staan zolang ze rijden
    return cur.standings.filter((s) => !isOut(s, cur.standings[0]) && (m.groupOf.get(s.nr)?.kind !== "gelost" || follow.has(s.nr))).map((s, i) => {
      const exp = s.lastLap && s.lastLap > 20 && s.lastLap < 60 ? s.lastLap : avg;
      const since = s.time != null ? clock - s.time : 0;
      const frac = s.finished ? 0 : Math.min(0.985, Math.max(0, since / exp));
      return { s, frac, lane: ((i % 3) - 1) * 2.2, kind: m.groupOf.get(s.nr)?.kind ?? "achter" };
    });
  }, [cur.standings, clock, avg, m.groupOf, follow]);

  const W = STRAIGHT + 2 * R + 70, H = 2 * R + 34;
  /** Tekstmaat in schermpixels, onafhankelijk van de schaal van de tekening */
  const fs = (p: number) => p / ((px || W) / W);
  const finishA = pointAt(0, -5), finishB = pointAt(0, 5);
  const leader = cur.standings[0];

  // Labels: kop van elke groep op dezelfde ronde als de leider + gevolgde rijders
  const candidates = riders
    .filter((r) => follow.has(r.s.nr) || m.groups.some((g) => g.members[0]?.nr === r.s.nr && g.lapsDown === 0 && g.members.length > 1))
    .sort((a, b) => Number(follow.has(b.s.nr)) - Number(follow.has(a.s.nr)));
  // Geen labels die op elkaar vallen: gevolgde rijders eerst, daarna groepskoppen
  const minDist = fs(14);
  const labels: typeof candidates = [];
  for (const c of candidates) {
    const p = pointAt(c.frac * LEN, 13);
    if (labels.every((l) => { const q = pointAt(l.frac * LEN, 13); return Math.hypot(p.x - q.x, p.y - q.y) > minDist; })) labels.push(c);
  }

  return (
    <Card>
      <CardTitle right={<span className="text-xs text-ink-2">{live ? "positie = prognose op basis van laatste passage" : "stilstaand: geen live data"}</span>}>
        Op het ijs
      </CardTitle>
      <svg ref={ref} viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`} className="w-full" role="img" aria-label="Bovenaanzicht van de baan met geschatte posities">
        <path d={ovalPath(7)} fill="none" stroke="var(--grid)" strokeWidth={1} />
        <path d={ovalPath(0)} fill="none" stroke="var(--surface-2)" strokeWidth={13} strokeLinejoin="round" />
        <path d={ovalPath(-7)} fill="none" stroke="var(--grid)" strokeWidth={1} />
        <line x1={finishA.x} y1={finishA.y} x2={finishB.x} y2={finishB.y} stroke="var(--accent)" strokeWidth={1.5} />
        <text x={finishA.x} y={finishB.y + fs(12)} textAnchor="middle" fontSize={fs(11)} fill="var(--text-2)">finish</text>
        <text x={0} y={-fs(6)} textAnchor="middle" fontSize={Math.min(16, fs(40))} fontWeight={700} fill="var(--text)" className="tabular">
          {cur.race.lapsToGo ?? "–"}
        </text>
        <text x={0} y={fs(14)} textAnchor="middle" fontSize={fs(12)} fill="var(--text-2)">ronden te gaan</text>
        {leader && (
          <text x={0} y={fs(30)} textAnchor="middle" fontSize={fs(11)} fill="var(--text-2)">
            leider {leader.name}
          </text>
        )}
        {riders
          .slice()
          .sort((a, b) => Number(follow.has(a.s.nr)) - Number(follow.has(b.s.nr)))
          .map(({ s, frac, lane, kind }) => {
            const p = pointAt(frac * LEN, lane);
            const f = follow.has(s.nr);
            return (
              <g key={s.nr}>
                <title>{`${s.pos}. ${s.name} · ${s.lapsDown ? `−${s.lapsDown} rnd` : s.gap ? fmtGap(s.gap) + " s" : "leider"}`}</title>
                <circle cx={p.x} cy={p.y} r={Math.max(f ? 2.8 : 2, fs(f ? 6 : 4.5))} fill={GROUP_COLOR[kind]} stroke={f ? "var(--accent)" : "var(--surface)"} strokeWidth={f ? 1 : 0.5} />
              </g>
            );
          })}
        {labels.map(({ s, frac }) => {
          const p = pointAt(frac * LEN, 0);
          const out = pointAt(frac * LEN, 13);
          const f = follow.has(s.nr);
          return (
            <g key={`l${s.nr}`} pointerEvents="none">
              <line x1={p.x} y1={p.y} x2={out.x} y2={out.y} stroke="var(--text-2)" strokeWidth={0.3} />
              <text x={out.x} y={out.y} textAnchor={out.x > 5 ? "start" : out.x < -5 ? "end" : "middle"} dominantBaseline="middle" fontSize={fs(12)} fontWeight={f ? 700 : 500} fill={f ? "var(--accent)" : "var(--text)"}>
                {s.name.split(" ").slice(-1)[0]}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {(["kop", "achtervolging", "peloton", "achter"] as const)
          .filter((k) => riders.some((r) => r.kind === k || (k === "achter" && r.kind === "gelost")))
          .map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: GROUP_COLOR[k] }} />
              {{ kop: "Kop", achtervolging: "Achtervolging", peloton: "Peloton", achter: riders.some((r) => r.kind === "gelost") ? "Achter / gelost" : "Achter" }[k]}
            </span>
          ))}
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2 border-accent" />gevolgd</span>
      </div>
    </Card>
  );
}
