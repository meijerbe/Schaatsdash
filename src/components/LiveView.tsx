import { useEffect, useRef, useState } from "react";
import { Star } from "lucide-react";
import type { RaceModel } from "@/lib/hooks";
import type { GroupKind, RaceGroup } from "@/lib/derive";
import { bib, cn, fmtGap, fmtTime, kmh } from "@/lib/format";
import { Card, CardTitle, Delta } from "./ui";
import { isOut } from "@/lib/derive";
import { RailBlock } from "./Shell";
import { TrackView } from "./TrackView";

export const GROUP_COLOR: Record<GroupKind, string> = {
  kop: "var(--series-1)",
  achtervolging: "var(--series-2)",
  peloton: "var(--series-3)",
  achter: "var(--series-4)",
  gelost: "var(--series-4)",
};


interface Props {
  m: RaceModel;
  follow: Set<number>;
  onToggleFollow: (nr: number) => void;
  live?: boolean;
  delay?: number;
  ended?: boolean;
}

export function LiveView({ m, follow, onToggleFollow, live = true, delay, ended, inline }: Props & { inline?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <RaceHero m={m} ended={ended} />
        {inline}
        <TrackView m={m} follow={follow} live={live} delay={delay} ended={ended} />
      </div>
      <Card>
        <CardTitle right={<span className="text-xs text-ink-2">Tik op een rijder om te volgen</span>}>Koerssituatie</CardTitle>
        <GapStrip groups={m.groups} follow={follow} />
        <div className="mt-3 grid gap-2">
          {m.groups.map((g) => <GroupRow key={g.id} g={g} follow={follow} onToggleFollow={onToggleFollow} posDelta={m.posDelta} names={m.shortOf} />)}
        </div>
      </Card>
    </div>
  );
}

/** Zijkolom van een marathon of massastart: gevolgde rijders, sprints, verschuivingen en cijfers. */
export function LiveRail({ m, follow, onToggleFollow }: Omit<Props, "live">) {
  const cur = m.current!;
  return (
    <>
      <Followed m={m} follow={follow} onToggleFollow={onToggleFollow} />
      <Sprints m={m} follow={follow} />
      <Movers m={m} />
      <RailBlock title="Wedstrijdcijfers">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Stat label="Gemiddelde ronde" value={fmtTime(cur.stats.avgLap)} sub={kmhLabel(cur.stats.avgLap)} />
          <Stat label="Snelste ronde" value={fmtTime(cur.stats.fastestLap?.time)}
            sub={cur.stats.fastestLap ? `${nameOf(m, cur.stats.fastestLap.nr)}, ronde ${cur.stats.fastestLap.lap ?? "?"}` : undefined} />
          <Stat label="Gestart" value={String(cur.stats.started ?? cur.standings.length)} />
          <Stat label="Actief" value={String(cur.standings.filter((s) => !isOut(s, cur.standings[0])).length)} />
        </dl>
      </RailBlock>
    </>
  );
}

const kmhLabel = (s: number | null | undefined) => {
  const v = kmh(s);
  return v ? `${v.toLocaleString("nl-NL", { maximumFractionDigits: 1 })} km/u` : undefined;
};
const nameOf = (m: RaceModel, nr: number) => m.current?.standings.find((s) => s.nr === nr)?.name ?? "";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="tabular text-xl font-semibold">{value}</dd>
      {sub && <dd className="text-xs text-ink-2">{sub}</dd>}
    </div>
  );
}

function RaceHero({ m, ended }: { m: RaceModel; ended?: boolean }) {
  const r = m.current!.race;
  const leaderLaps = m.current!.standings[0]?.laps ?? 0;
  const total = r.lapsTotal ?? 0;
  const pct = total ? Math.min(100, ((total - (r.lapsToGo ?? total)) / total) * 100) : 0;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm text-ink-2">{ended ? "Afgelopen, gereden" : "Nog te gaan"}</div>
          <div className="tabular text-7xl font-bold leading-none @xl:text-8xl">
            {ended ? total : r.lapsToGo ?? "–"}
            <span className="ml-2 text-2xl font-medium text-ink-2">{ended ? "ronden" : `/ ${total || "?"} ronden`}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-right">
          <span className="text-xs text-ink-2">Duur</span>
          <span className="text-xs text-ink-2">{ended ? "Winnaar" : "Leider"}</span>
          <span className="tabular text-2xl font-semibold">{fmtTime(r.duration, 0)}</span>
          <span className="text-2xl font-semibold">{m.shortOf.get(m.current!.standings[0]?.nr) ?? "–"}</span>
        </div>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-2">
        <span>Leider in ronde {leaderLaps}</span>
        <span>{pct.toFixed(0)}%</span>
      </div>
    </Card>
  );
}

/** Eén lijn van kop naar achteren: groepen als stippen op hun achterstand (s). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(300);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Eén lijn van kop naar achteren: groepen als stippen op hun achterstand (s). */
function GapStrip({ groups, follow }: { groups: RaceGroup[]; follow: Set<number> }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const onLap = groups.filter((g) => g.lapsDown === groups[0]?.lapsDown);
  const lapped = groups.filter((g) => g.lapsDown !== groups[0]?.lapsDown);
  const maxGap = Math.max(5, ...onLap.map((g) => g.gap ?? 0));
  const H = 92, pad = 28, cy = 40;
  const x = (gap: number | null) => pad + ((gap ?? 0) / maxGap) * (W - 2 * pad);
  const maxSize = Math.max(...groups.map((g) => g.members.length), 1);
  const ticks = [0, maxGap / 2, maxGap];

  return (
    <div ref={ref} className="w-full min-w-0 overflow-hidden">
      <svg width={W} height={H} role="img" aria-label="Achterstand per groep op de leider">
        <line x1={pad} x2={W - pad} y1={cy} y2={cy} stroke="var(--grid)" strokeWidth={2} />
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor="middle" fontSize={12} fill="var(--text-2)" className="tabular">
            {t === 0 ? "kop" : `+${t < 10 ? t.toFixed(1) : t.toFixed(0)}s`}
          </text>
        ))}
        {onLap.map((g) => {
          const r = 10 + 14 * Math.sqrt(g.members.length / maxSize);
          const hasFollowed = g.members.some((mm) => follow.has(mm.nr));
          return (
            <g key={g.id}>
              <title>{`${g.label}: ${g.gap ? fmtGap(g.gap) + " s" : "leiders"}`}</title>
              <circle cx={x(g.gap)} cy={cy} r={r} fill={GROUP_COLOR[g.kind]} stroke={hasFollowed ? "var(--accent)" : "var(--surface)"} strokeWidth={hasFollowed ? 3 : 2} />
              <text x={x(g.gap)} y={cy + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill="#fff">{g.members.length}</text>
            </g>
          );
        })}
      </svg>
      {lapped.length > 0 && (
        <p className="mt-1 text-sm text-ink-2">
          Op ronde-achterstand: {lapped.map((g) => `${g.members.length} rijder${g.members.length > 1 ? "s" : ""} (${lapRange(g, groups[0].lapsDown)})`).join(" · ")}
        </p>
      )}
    </div>
  );
}

function lapRange(g: RaceGroup, base = 0) {
  const ls = g.members.map((m) => m.lapsDown - base);
  const lo = Math.min(...ls), hi = Math.max(...ls);
  return lo === hi ? `−${lo} rnd` : `−${lo} tot −${hi} rnd`;
}

function GroupRow({ g, follow, onToggleFollow, posDelta, names }: {
  g: RaceGroup; follow: Set<number>; onToggleFollow: (nr: number) => void; posDelta: Map<number, number>; names: Map<number, string>;
}) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-3 rounded-full" style={{ background: GROUP_COLOR[g.kind] }} aria-hidden />
          <span className="font-semibold">{g.label}</span>
        </div>
        <span className="tabular text-sm text-ink-2">
          {g.lapsDown ? lapRange(g) : g.gap ? `${fmtGap(g.gap)} s` : "aan kop"}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {g.members.map((r) => (
          <button
            key={r.nr}
            onClick={() => onToggleFollow(r.nr)}
            className={cn(
              "inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-sm transition",
              follow.has(r.nr) ? "border-accent bg-accent/15 font-semibold" : "border-line hover:bg-surface-2",
            )}
            title={`${r.pos}. ${r.name}`}
          >
            <span className="tabular text-xs text-ink-2">{bib(r.nr)}</span>
            {names.get(r.nr) ?? r.name}
            {r.breakaway ? <span className="rounded bg-accent px-1 text-[10px] font-bold text-white" title="Officiële uitloper (jury)">U{r.breakaway}</span> : null}
            {(posDelta.get(r.nr) ?? 0) !== 0 && <Delta value={posDelta.get(r.nr)} />}
          </button>
        ))}
      </div>
      {g.guests?.length ? (
        <div className="mt-3 border-t border-line pt-2">
          <p className="mb-1.5 text-xs text-ink-2">Rijdt mee met minder ronden</p>
          <div className="flex flex-wrap gap-1.5">
            {g.guests.map(({ rider: r, down, droppedAt }) => (
              <button key={r.nr} onClick={() => onToggleFollow(r.nr)}
                className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-dashed px-2 text-sm", follow.has(r.nr) ? "border-accent bg-accent/15 font-semibold" : "border-line hover:bg-surface-2")}>
                <span className="tabular text-xs text-ink-2">{bib(r.nr)}</span>
                {names.get(r.nr) ?? r.name}
                <span className="text-xs text-ink-2">−{down} rnd, {droppedAt != null ? `teruggezakt in ronde ${droppedAt}` : "gedubbeld"}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Followed({ m, follow, onToggleFollow }: Props) {
  const rows = m.current!.standings.filter((s) => follow.has(s.nr));
  return (
    <RailBlock title="Gevolgde rijders">
      {!rows.length && <p className="text-sm text-ink-2">Nog niemand. Tik op een naam in de groepen of zet een ster in de stand.</p>}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {rows.map((r) => {
          const g = m.groupOf.get(r.nr);
          return (
            <li key={`${r.nr}-${r.laps}`} className="flash flex items-center gap-3 rounded-lg bg-surface p-2.5">
              <div className="tabular w-9 text-center text-2xl font-bold">{r.pos}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{r.name}</div>
                <div className="flex items-center gap-2 text-xs text-ink-2">
                  {g && <span className="size-2 rounded-full" style={{ background: GROUP_COLOR[g.kind] }} aria-hidden />}
                  <span className="truncate">{g?.label} · {m.sponsorOf.get(r.nr) ?? ""}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="tabular font-semibold">{r.lapsDown ? `−${r.lapsDown} rnd` : r.gap ? fmtGap(r.gap) : "kop"}</div>
                <div className="tabular text-xs text-ink-2">ronde {fmtTime(r.lastLap, 2)}</div>
              </div>
              <Delta value={m.posDelta.get(r.nr)} />
              <button aria-label="Niet meer volgen" onClick={() => onToggleFollow(r.nr)} className="text-accent">
                <Star className="size-5 fill-current" />
              </button>
            </li>
          );
        })}
      </ul>
    </RailBlock>
  );
}

function Movers({ m }: { m: RaceModel }) {
  if (!m.previous) return null;
  const rows = m.current!.standings
    .map((s) => ({ s, d: m.posDelta.get(s.nr) ?? 0 }))
    .filter((x) => x.d !== 0)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 6);
  return (
    <RailBlock title="Grootste verschuivingen">
      {!rows.length && <p className="text-sm text-ink-2">Geen positiewissels sinds vorige update.</p>}
      <ul className="grid gap-1 text-sm">
        {rows.map(({ s, d }) => (
          <li key={s.nr} className="flex items-center justify-between gap-2">
            <span className="truncate"><span className="tabular text-ink-2">{s.pos}.</span> {s.name}</span>
            <Delta value={d} />
          </li>
        ))}
      </ul>
    </RailBlock>
  );
}

/** Sprintklassement (veld "Punten" uit de live-bron); alleen zichtbaar als er punten zijn. */
function Sprints({ m, follow }: { m: RaceModel; follow: Set<number> }) {
  const rows = m.current!.standings
    .filter((s) => (s.points ?? 0) > 0)
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.pos - b.pos)
    .slice(0, 8);
  if (!rows.length) return null;
  const max = rows[0].points ?? 1;
  return (
    <RailBlock title="Sprintpunten">
      <ul className="grid gap-1.5 text-sm">
        {rows.map((s) => (
          <li key={s.nr} className="grid grid-cols-[minmax(0,9rem)_1fr_2rem] items-center gap-2">
            <span className={cn("truncate", follow.has(s.nr) && "font-semibold text-accent")}>{s.name}</span>
            <span className="h-2 rounded-r bg-s1" style={{ width: `${((s.points ?? 0) / max) * 100}%` }} />
            <span className="tabular text-right font-semibold">{s.points}</span>
          </li>
        ))}
      </ul>
    </RailBlock>
  );
}
