import { useMemo, useState } from "react";
import type { RaceModel } from "@/lib/hooks";
import { leadByTeam, leadStats } from "@/lib/derive";
import { cn } from "@/lib/format";
import { Card, CardTitle, Tabs } from "./ui";

/**
 * Kopwerk per rijder en per ploeg/land: hoe vaak iemand als eerste van zijn groep over de streep kwam.
 * Twee tinten in één balk: kop van de koers (donker) en kop van een achterliggende groep (licht).
 */
export function KopwerkCard({ m, follow, teamLabel = "Ploeg" }: { m: RaceModel; follow: Set<number>; teamLabel?: string }) {
  const [mode, setMode] = useState<"rijder" | "ploeg">("rijder");
  const rows = useMemo(() => leadStats(m.history), [m.history]);
  const teams = useMemo(() => leadByTeam(rows, m.sponsorOf), [rows, m.sponsorOf]);
  const nameOf = useMemo(() => new Map(m.current?.standings.map((s) => [s.nr, s.name]) ?? []), [m.current]);
  const laps = Math.max(0, ...rows.map((r) => r.laps));

  if (laps < 3) {
    return (
      <Card>
        <CardTitle>Kopwerk</CardTitle>
        <p className="text-sm text-ink-2">
          Nog te weinig ronden vastgelegd ({laps}). Kopwerk bouwt zich op zolang een scherm live meekijkt; bij ISU-massastarts
          is het direct compleet.
        </p>
      </Card>
    );
  }

  const list = mode === "rijder"
    ? rows.slice(0, 12).map((r) => ({ key: String(r.nr), label: nameOf.get(r.nr) ?? `#${r.nr}`, sub: m.sponsorOf.get(r.nr) ?? "", race: r.raceLead, group: r.groupLead, hl: follow.has(r.nr) }))
    : teams.slice(0, 12).map((t) => ({ key: t.team, label: t.team, sub: `${t.riders} rijder${t.riders > 1 ? "s" : ""}`, race: t.raceLead, group: t.groupLead, hl: false }));
  const max = Math.max(1, ...list.map((x) => x.group));

  return (
    <Card>
      <CardTitle
        right={<Tabs value={mode} onChange={setMode} items={[{ value: "rijder", label: "Rijder" }, { value: "ploeg", label: teamLabel }]} />}
      >
        Kopwerk
      </CardTitle>
      <ul className="grid gap-2 text-sm">
        {list.map((x) => (
          <li key={x.key} className="grid grid-cols-[minmax(0,11rem)_1fr_4.5rem] items-center gap-2">
            <span className="min-w-0">
              <span className={cn("block truncate", x.hl && "font-semibold text-accent")}>{x.label}</span>
              <span className="block truncate text-xs text-ink-2">{x.sub}</span>
            </span>
            <span className="flex h-3 gap-[2px]" title={`${x.group} rondes kop van een groep, waarvan ${x.race} kop van de koers`}>
              {x.race > 0 && <span className="rounded-l bg-s1" style={{ width: `${(x.race / max) * 100}%` }} />}
              {x.group - x.race > 0 && (
                <span className={cn("bg-s1/40", x.race ? "rounded-r" : "rounded")} style={{ width: `${((x.group - x.race) / max) * 100}%` }} />
              )}
            </span>
            <span className="tabular text-right">
              <b>{x.group}</b>
              <span className="text-ink-2"> / {Math.round((x.group / laps) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-s1" />kop van de koers</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-s1/40" />kop van een achterliggende groep</span>
        <span>· % van {laps} ronden</span>
      </div>
      <p className="mt-2 text-xs text-ink-2">
        Benadering: telt wie per ronde als eerste van zijn groep over de finishlijn kwam (groep = gat &lt; 1 s), niet wie de hele ronde op kop reed.
      </p>
    </Card>
  );
}
