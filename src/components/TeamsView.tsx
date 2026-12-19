import type { RaceModel } from "@/lib/hooks";
import { Card, CardTitle } from "./ui";

/** Ploegen: hoeveel rijders elke sponsor heeft en hoeveel daarvan in de kopgroep. */
export function TeamsView({ m }: { m: RaceModel }) {
  const max = Math.max(1, ...m.teams.map((t) => t.riders));
  const front = m.groups[0];
  return (
    <Card>
      <CardTitle
        right={
          <div className="flex gap-3 text-xs text-ink-2">
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-s1" />in {front?.label.toLowerCase() ?? "kopgroep"}</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-ink-2/40" />overig</span>
          </div>
        }
      >
        Ploegen
      </CardTitle>
      <ul className="grid gap-3">
        {m.teams.map((t) => (
          <li key={t.sponsor} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm">
            <span className="truncate font-medium" title={t.sponsor}>{t.sponsor}</span>
            <div className="flex h-5 gap-[2px]" title={t.names.join(", ")}>
              <div className="rounded-l bg-s1" style={{ width: `${(t.inFront / max) * 100}%`, borderRadius: t.inFront === t.riders ? 4 : undefined }} />
              <div className="rounded-r bg-ink-2/40" style={{ width: `${((t.riders - t.inFront) / max) * 100}%` }} />
            </div>
            <span className="tabular text-ink-2">{t.inFront}/{t.riders} · beste {t.bestPos}e</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-2">Ploegen met meerdere rijders vooraan kunnen het tempo controleren of aanvallen afwisselen.</p>
    </Card>
  );
}
