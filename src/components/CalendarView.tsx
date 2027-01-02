import { useState } from "react";
import { SRC } from "@/lib/isu";
import { brief, useAgenda, type Item } from "@/lib/agenda";
import { cn } from "@/lib/format";
import { Card, Tabs } from "./ui";
import { Page, RailBlock, WithRail } from "./Shell";

type Kind = "alles" | "langebaan" | "marathon";
const span = (i: Item) => {
  const f = (d: Date, m = true) => d.toLocaleDateString("nl-NL", m ? { day: "numeric", month: "short" } : { day: "numeric" });
  if (i.kind === "marathon" || i.start.toDateString() === i.last.toDateString()) return f(i.start);
  return `${f(i.start, i.start.getMonth() !== i.last.getMonth())}–${f(i.last)}`;
};

/** Kalender: marathons (per baan de ingeplande of laatste wedstrijd), ISU-toernooien en KNSB-langebaan. */
export function CalendarView({ go }: { go: (hash: string) => void }) {
  const { live, upcoming, recent, errors, loading, loadingMarathons, sourceDown } = useAgenda();
  const [kind, setKind] = useState<Kind>("alles");
  const pick = (l: Item[]) => l.filter((i) => kind === "alles" || (kind === "marathon") === (i.kind === "marathon"));
  const now = pick(live), past = pick(recent);
  const months = new Map<string, Item[]>();
  for (const i of pick(upcoming).slice(0, 40)) {
    const m = i.start.toLocaleDateString("nl-NL", { month: "long", year: "numeric" });
    months.set(m, [...(months.get(m) ?? []), i]);
  }

  return (
    <Page
      title="Kalender"
      actions={<Tabs<Kind> value={kind} onChange={setKind} items={[{ value: "alles", label: "Alles" }, { value: "langebaan", label: "Langebaan" }, { value: "marathon", label: "Marathon" }]} />}
      foot="Marathons staan er pas in als livemarathon.schaatsen.nl ze heeft klaargezet, vaak kort vooraf. Langebaan komt uit de seizoenskalenders van ISU en KNSB."
    >
      {errors.length > 0 && <Card className="text-sm text-bad">Niet alles kon worden opgehaald. {errors.join(". ")}</Card>}
      {sourceDown && kind !== "langebaan" && <Card className="text-sm">De livebron van de KNSB reageert niet. Je ziet de marathons die wij al hadden opgenomen; we blijven het proberen.</Card>}
      <WithRail rail={<RailBlock title="Afgelopen twee weken">{past.length ? <List items={past} go={go} compact /> : <p className="text-sm text-ink-2">{loading || (loadingMarathons && kind === "marathon") ? "Laden…" : "Geen wedstrijden."}</p>}</RailBlock>}>
        {(inline) => (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
            {now.length > 0 && (
              <section>
                <h2 className="mb-2 text-base font-bold">Nu bezig</h2>
                <div className="grid gap-3 @2xl:grid-cols-2 @6xl:grid-cols-3">
                  {now.map((i) => (
                    <button key={i.key} onClick={() => go(i.href)} className="rounded-xl bg-side p-5 text-left text-white hover:brightness-125">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#6fe08d]"><span className="size-2.5 rounded-full bg-[#46d06c]" />Live</span>
                      <span className="mt-3 block text-2xl font-bold leading-tight [font-stretch:88%]">{i.title}</span>
                      <span className="mt-1 block text-sm text-white/75">{i.where}, {span(i)}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {loading && <p className="text-sm text-ink-2">Kalender laden…</p>}
            {!loading && loadingMarathons && kind === "marathon" && <p className="text-sm text-ink-2">Marathons laden…</p>}
            {!loading && !months.size && !now.length && !(loadingMarathons && kind === "marathon") && <p className="text-sm text-ink-2">Geen komende wedstrijden in deze selectie.</p>}
            <div className="grid items-start gap-x-6 gap-y-6 @3xl:grid-cols-2">
              {[...months].map(([m, l]) => <section key={m} className="min-w-0"><h2 className="mb-1 text-base font-bold first-letter:uppercase">{m}</h2><List items={l} go={go} /></section>)}
            </div>
            {inline}
          </div>
        )}
      </WithRail>
    </Page>
  );
}

function List({ items, go, compact }: { items: Item[]; go: (h: string) => void; compact?: boolean }) {
  return (
    <ul className="-mx-2">
      {items.map((i) => (
        <li key={i.key} className="border-t border-line first:border-t-0">
          <button onClick={() => go(i.href)} className={cn("grid w-full items-baseline gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface", compact ? "grid-cols-[4rem_minmax(0,1fr)] text-sm" : "grid-cols-[6rem_minmax(0,1fr)_auto]")}>
            <span className="tabular text-sm text-ink-2">
              {span(i)}
              {i.kind === "marathon" && !compact && <span className="block text-xs">{i.start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{i.kind === "isu" ? brief(i.title) : i.title}</span>
              <span className="block truncate text-xs text-ink-2">{[i.where, ...i.tags].join(", ")}</span>
            </span>
            {!compact && <span className="text-xs text-ink-2">{i.kind === "marathon" ? "Marathon" : SRC[i.kind].label}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
