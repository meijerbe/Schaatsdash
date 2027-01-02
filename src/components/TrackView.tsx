import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RaceModel } from "@/lib/hooks";
import type { Standing } from "@/lib/schema";
import { fmtGap } from "@/lib/format";
import { raceKey } from "@/lib/schema";
import { isOut } from "@/lib/derive";
import { Card, CardTitle } from "./ui";
import { GROUP_COLOR } from "./LiveView";

/**
 * Bovenaanzicht van een 400m-baan met de geschatte positie van elke rijder.
 *
 * De bron geeft alleen passagetijden op de finishlijn. Positie = (geschatte racetijd nu − laatste
 * passage) / verwachte rondetijd. De racetijd wordt geschat uit de laatst ontvangen passage plus de
 * verstreken tijd sinds die binnenkwam; de verwachte rondetijd is de laatste ronde van de rijder.
 * Een rijder die "te laat" is, rijdt langzaam uitlopend door tot zijn volgende passage binnen is.
 *
 * De stippen bewegen buiten React om (requestAnimationFrame): elke stip stuurt zijn snelheid bij naar de
 * geschatte positie in plaats van ernaartoe te springen wanneer er nieuwe data komt.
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

/**
 * Geschatte racetijd (s). Passages komen met wisselende vertraging binnen; de snelst binnengekomen van de
 * laatste twaalf geeft de beste schatting, zodat de klok niet verspringt bij elke update.
 */
function useRaceClock(standings: Standing[], race: string) {
  const obs = useRef<{ race: string; latest: number; offsets: number[] }>({ race: "", latest: 0, offsets: [] });
  // Derde tijd van boven: één foute tijd van een rijder zet de klok dan niet vooruit
  const times = standings.map((s) => s.time ?? 0).sort((a, b) => b - a);
  const latest = times[Math.min(2, times.length - 1)] ?? 0;
  const o = obs.current;
  if (o.race !== race || latest < o.latest - 60) obs.current = { race, latest, offsets: [latest - performance.now() / 1000] };
  else if (latest > o.latest) { o.latest = latest; o.offsets = [...o.offsets.slice(-11), latest - performance.now() / 1000]; }
  return () => Math.max(...obs.current.offsets) + performance.now() / 1000;
}

/** Deel van de ronde sinds de laatste passage; voorbij de finish loopt het steeds trager uit, tot hooguit 30% */
const COAST = 0.3;
function expected(since: number, lap: number) {
  const x = Math.max(0, since / lap);
  return x <= 1 ? x : 1 + COAST * (1 - Math.exp(-(x - 1) / COAST));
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
  const clock = useRaceClock(cur.standings, raceKey(cur.race));
  const frozen = finished || !live;
  const avg = cur.stats.avgLap ?? 31;

  const riders = useMemo(() => {
    // Het rugnummer bepaalt een kleine, vaste zijwaartse verschuiving zodat stippen niet samenvallen
    // Gelosten en uitstappers horen niet bij de koers; gevolgde rijders blijven staan zolang ze rijden
    return cur.standings.filter((s) => !isOut(s, cur.standings[0]) && (m.groupOf.get(s.nr)?.kind !== "gelost" || follow.has(s.nr))).map((s) => {
      const exp = s.lastLap && s.lastLap > 20 && s.lastLap < 60 ? s.lastLap : avg;
      return { s, exp, lane: ((s.nr % 3) - 1) * 2.2, kind: m.groupOf.get(s.nr)?.kind ?? "achter" };
    });
  }, [cur.standings, avg, m.groupOf, follow]);

  const W = STRAIGHT + 2 * R + 70, H = 2 * R + 34;
  /** Tekstmaat in schermpixels, onafhankelijk van de schaal van de tekening */
  const fs = (p: number) => p / ((px || W) / W);
  const finishA = pointAt(0, -5), finishB = pointAt(0, 5);
  const leader = cur.standings[0];

  // Labels: kop van elke groep op dezelfde ronde als de leider + gevolgde rijders
  const candidates = riders
    .filter((r) => follow.has(r.s.nr) || m.groups.some((g) => g.members[0]?.nr === r.s.nr && g.lapsDown === 0 && g.members.length > 1))
    .sort((a, b) => Number(follow.has(b.s.nr)) - Number(follow.has(a.s.nr)));
  const shown = useRef(new Map<number, number>());
  const scene = { riders, candidates, clock, frozen, minDist: fs(14), halfW: W / 2 };
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  const draw = useRef((dt: number) => {
    const svg = ref.current;
    if (!svg) return;
    const { riders, candidates, clock, frozen, minDist, halfW } = sceneRef.current;
    const now = clock();
    for (const { s, exp, lane } of riders) {
      const target = s.finished || s.time == null ? 0 : expected(frozen ? 0 : now - s.time, exp);
      const old = shown.current.get(s.nr);
      let pos = target;
      if (old != null && !frozen) {
        // Kortste weg over de baan; een groot verschil (na een onderbreking) in één keer overnemen
        const diff = ((((target - old) % 1) + 1.5) % 1) - 0.5;
        const pace = (target < 1 ? 1 : 1 - (target - 1) / COAST) / exp;
        if (Math.abs(diff) < 0.35) pos = old + dt * Math.min(2.5 / exp, Math.max(0, pace + diff * 0.5));
      }
      pos %= 1;
      shown.current.set(s.nr, pos);
      const p = pointAt(pos * LEN, lane);
      svg.querySelector(`[data-nr="${s.nr}"]`)?.setAttribute("transform", `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
    }
    // Geen labels die op elkaar vallen: gevolgde rijders eerst, daarna groepskoppen
    const placed: Pt[] = [];
    for (const { s } of candidates) {
      const g = svg.querySelector(`[data-label="${s.nr}"]`);
      if (!g) continue;
      const at = (shown.current.get(s.nr) ?? 0) * LEN;
      const p = pointAt(at, 0), out = pointAt(at, 13);
      const free = placed.every((q) => Math.hypot(out.x - q.x, out.y - q.y) > minDist);
      g.setAttribute("visibility", free ? "visible" : "hidden");
      if (!free) continue;
      placed.push(out);
      const line = g.firstElementChild!, text = g.lastElementChild!;
      for (const [k, v] of [["x1", p.x], ["y1", p.y], ["x2", out.x], ["y2", out.y]] as const) line.setAttribute(k, v.toFixed(2));
      // Lange namen binnen de tekening houden
      const room = halfW - (text as SVGTextElement).getComputedTextLength() - 1;
      text.setAttribute("x", (out.x > 5 ? Math.min(out.x, room) : out.x < -5 ? Math.max(out.x, -room) : out.x).toFixed(2));
      text.setAttribute("y", out.y.toFixed(2));
      text.setAttribute("text-anchor", out.x > 5 ? "start" : out.x < -5 ? "end" : "middle");
    }
  }).current;

  // Nieuwe stippen meteen op hun plek zetten, vóór het scherm tekent
  useLayoutEffect(() => draw(0));
  useEffect(() => {
    if (frozen) return;
    let id = 0, last = performance.now();
    const step = (t: number) => {
      draw(Math.min(0.25, Math.max(0, (t - last) / 1000)));
      last = t;
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [frozen, draw]);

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
          .map(({ s, kind }) => {
            const f = follow.has(s.nr);
            return (
              <g key={s.nr} data-nr={s.nr}>
                <title>{`${s.pos}. ${s.name} · ${s.lapsDown ? `−${s.lapsDown} rnd` : s.gap ? fmtGap(s.gap) + " s" : "leider"}`}</title>
                <circle r={Math.max(f ? 2.8 : 2, fs(f ? 6 : 4.5))} fill={GROUP_COLOR[kind]} stroke={f ? "var(--accent)" : "var(--surface)"} strokeWidth={f ? 1 : 0.5} />
              </g>
            );
          })}
        {candidates.map(({ s }) => {
          const f = follow.has(s.nr);
          return (
            <g key={`l${s.nr}`} data-label={s.nr} pointerEvents="none">
              <line stroke="var(--text-2)" strokeWidth={0.3} />
              <text dominantBaseline="middle" fontSize={fs(12)} fontWeight={f ? 700 : 500} fill={f ? "var(--accent)" : "var(--text)"}>
                {m.shortOf.get(s.nr) ?? s.name}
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
