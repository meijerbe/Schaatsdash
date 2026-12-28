import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { SD_READ_URL } from "@/lib/server";
import { Card, Note } from "@/components/ui";
import { Page, RailBlock, WithRail } from "@/components/Shell";
import { cn, fmtTime } from "@/lib/format";

/**
 * Seizoensoverzicht per rijder (sleutel: KNSB-relatienummer), uit de Supabase-opname.
 * Uitslagen komen uit de eindstand van elke opgenomen wedstrijd; kopwerk alleen uit wedstrijden
 * waarvan (bijna) elke ronde live is opgenomen.
 */

interface SeasonResult {
  race: string; date: string; track: string; title: string | null; category: string | null;
  pos: number; field: number; points: number; breakaway: boolean; fastest: number | null;
  group_lead: number | null; laps_known: number | null;
}
interface SeasonRider {
  id: string; name: string; sponsor: string | null; races: number; best: number; avg_pos: number;
  wins: number; podiums: number; top10: number; points: number; breakaways: number;
  fastest: number | null; fastest_races: number; group_lead: number; race_lead: number; laps_known: number;
  results: SeasonResult[];
}
interface SeasonResponse {
  season: number; category: string | null;
  categories: { category: string; races: number }[];
  riders: SeasonRider[];
}

type SortKey = "name" | "races" | "wins" | "podiums" | "top10" | "avg_pos" | "points" | "breakaways" | "fastest" | "kop";
const COLS: { key: SortKey; label: string; title?: string; asc?: boolean; num?: boolean }[] = [
  { key: "name", label: "Rijder", asc: true },
  { key: "races", label: "Wedstr.", num: true },
  { key: "wins", label: "Winst", num: true },
  { key: "podiums", label: "Podium", num: true },
  { key: "top10", label: "Top 10", num: true },
  { key: "avg_pos", label: "Gem. pos", asc: true, num: true },
  { key: "points", label: "Punten", title: "Sprintpunten in de eindstand", num: true },
  { key: "breakaways", label: "Uitlopers", title: "Wedstrijden waarin de jury de rijder in een uitloopgroep (U) zette", num: true },
  { key: "fastest", label: "Snelste", title: "Snelste ronde van het seizoen", asc: true, num: true },
  { key: "kop", label: "Kopwerk", title: "Aandeel ronden op kop van de eigen groep (alleen volledig opgenomen wedstrijden)", num: true },
];

const kopPct = (r: { group_lead: number | null; laps_known: number | null }) =>
  r.laps_known ? (r.group_lead ?? 0) / r.laps_known : null;

function seasonOf(d = new Date()) {
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

export function SeasonView({ go }: { go: (h: string) => void }) {
  const current = seasonOf();
  const [season, setSeason] = useState(current);
  const [cat, setCat] = useState<string | null>(() => localStorage.getItem("sd-season-cat") ?? "Topdivisie Mannen");
  const [data, setData] = useState<SeasonResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "wins", asc: false });
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setErr(null);
    const url = `${SD_READ_URL}?season=${season}${cat ? `&cat=${encodeURIComponent(cat)}` : ""}`;
    fetch(url, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: SeasonResponse) => setData(d))
      .catch((e: Error) => { if (e.name !== "AbortError") setErr(e.message); });
    return () => ac.abort();
  }, [season, cat]);

  const pickCat = (c: string) => {
    const v = c || null;
    setCat(v);
    if (v) localStorage.setItem("sd-season-cat", v); else localStorage.removeItem("sd-season-cat");
  };

  const races = useMemo(() => {
    const m = new Map<string, SeasonResult & { full: boolean }>();
    for (const r of data?.riders ?? []) for (const x of r.results)
      if (!m.has(x.race)) m.set(x.race, { ...x, full: false });
    for (const r of data?.riders ?? []) for (const x of r.results) if (x.laps_known) m.get(x.race)!.full = true;
    return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [data]);
  const anyKop = races.some((r) => r.full);
  const anyPoints = (data?.riders ?? []).some((r) => r.points > 0);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (data?.riders ?? []).filter((r) =>
      !needle || r.name.toLowerCase().includes(needle) || (r.sponsor ?? "").toLowerCase().includes(needle));
    const val = (r: SeasonRider): number | string | null =>
      sort.key === "kop" ? kopPct(r) : sort.key === "name" ? r.name : (r[sort.key] as number | null);
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const c = typeof va === "string" ? va.localeCompare(String(vb), "nl") : va - (vb as number);
      return sort.asc ? c : -c;
    });
  }, [data, sort, q]);

  const cols = COLS.filter((c) => (c.key !== "kop" || anyKop) && (c.key !== "points" || anyPoints));

  return (
    <Page
      title="Seizoen marathon"
      meta={data ? <span>{races.length} wedstrijden, {data.riders.length} rijders, {races.filter((r) => r.full).length} met volledige rondedata</span> : <span>Per rijder over alle opgenomen wedstrijden</span>}
      actions={<>
          <label className="grid gap-1 text-xs text-ink-2">
            <span className="sr-only">Seizoen</span>
            <select value={season} onChange={(e) => setSeason(Number(e.target.value))} className="h-10 rounded-lg border border-line bg-surface px-2 text-sm text-ink">
              {[current, current - 1].map((y) => <option key={y} value={y}>{y}/{String(y + 1).slice(2)}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-ink-2">
            <span className="sr-only">Categorie</span>
            <select value={cat ?? ""} onChange={(e) => pickCat(e.target.value)} className="h-10 max-w-[16rem] rounded-lg border border-line bg-surface px-2 text-sm text-ink">
              <option value="">Alle categorieën</option>
              {cat && !data?.categories.some((c) => c.category === cat) && <option value={cat}>{cat}</option>}
              {data?.categories.map((c) => <option key={c.category} value={c.category}>{c.category} ({c.races})</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-ink-2">
            <span className="sr-only">Zoeken</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek naam of ploeg" className="h-10 w-44 rounded-lg border border-line bg-surface px-3 text-sm text-ink" />
          </label>
      </>}
    >
      {err && <Card className="text-sm text-bad">Kon seizoensdata niet laden: {err}</Card>}
      {!data && !err && <Card className="text-sm text-ink-2">Laden…</Card>}

      {data && (
        <WithRail rail={<RailBlock title="Opgenomen wedstrijden">
            <ul className="-mx-2 grid gap-1 text-sm">
              {races.map((x) => (
                <li key={x.race}>
                  <button onClick={() => go(`/${encodeURIComponent(x.track)}`)} className="grid w-full grid-cols-[3.5rem_minmax(0,1fr)] items-baseline gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface">
                    <span className="tabular text-ink-2">{new Date(x.date).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}</span>
                    <span className="min-w-0"><span className="block truncate font-medium">{x.title ?? x.track}</span><span className="block truncate text-xs text-ink-2">{x.track}{!cat && x.category ? `, ${x.category}` : ""}{x.full ? ", rondedata" : ""}</span></span>
                  </button>
                </li>
              ))}
            </ul>
            <Note label="Wat staat er in deze lijst?">
              Livemarathon bewaart per baan alleen de laatste wedstrijd. Oudere wedstrijden staan hier alleen als ze
              zijn opgenomen; de opname draait automatisch tijdens elke wedstrijd. Kopwerk ontstaat alleen uit wedstrijden
              met volledige rondedata. Uitlopers is de U-markering van de jury in de eindstand, geen eigen schatting.
            </Note>
</RailBlock>}>
          {(inline) => <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <Card className="overflow-hidden p-0!">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-surface-2 text-xs text-ink-2">
                  <tr>
                    <th className="w-8" />
                    {cols.map((c) => (
                      <th key={c.key} title={c.title} className={cn("px-2 py-2 font-semibold", c.num ? "text-right" : "text-left")}>
                        <button
                          className={cn("hover:text-ink", sort.key === c.key && "text-ink")}
                          onClick={() => setSort((s) => ({ key: c.key, asc: s.key === c.key ? !s.asc : !!c.asc }))}
                        >
                          {c.label}{sort.key === c.key ? (sort.asc ? " ↑" : " ↓") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const isOpen = open === r.id;
                    const kp = kopPct(r);
                    return (
                      <Fragment key={r.id}>
                        <tr className={cn("cursor-pointer border-t border-line hover:bg-surface-2", isOpen && "bg-surface-2")} onClick={() => setOpen(isOpen ? null : r.id)}>
                          <td className="pl-2 text-ink-2">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                          {cols.map((c) => (
                            <td key={c.key} className={cn("px-2 py-2", c.num && "tabular text-right")}>
                              {c.key === "name" ? (
                                <span className="block min-w-[10rem]">
                                  <span className="font-medium">{r.name}</span>
                                  {r.sponsor && <span className="block truncate text-xs text-ink-2">{r.sponsor}</span>}
                                </span>
                              ) : c.key === "fastest" ? (r.fastest != null ? r.fastest.toFixed(2) : "–")
                                : c.key === "kop" ? (kp != null ? `${Math.round(kp * 100)}%` : "–")
                                : c.key === "avg_pos" ? r.avg_pos.toFixed(1)
                                : (r[c.key] as number) || <span className="text-ink-2">0</span>}
                            </td>
                          ))}
                        </tr>
                        {isOpen && (
                          <tr className="bg-surface-2/50">
                            <td />
                            <td colSpan={cols.length} className="px-2 pb-3">
                              <RiderResults r={r} go={go} showKop={anyKop} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {!rows.length && (
                    <tr><td colSpan={cols.length + 1} className="px-3 py-6 text-center text-ink-2">Geen rijders gevonden.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

            {inline}
          </div>}
        </WithRail>
      )}
    </Page>
  );
}

function RiderResults({ r, go, showKop }: { r: SeasonRider; go: (h: string) => void; showKop: boolean }) {
  return (
    <table className="mt-1 w-full text-xs">
      <thead className="text-ink-2">
        <tr>
          <th className="py-1 text-left font-medium">Datum</th>
          <th className="py-1 text-left font-medium">Wedstrijd</th>
          <th className="py-1 text-right font-medium">Pos</th>
          <th className="py-1 text-right font-medium">Punten</th>
          <th className="py-1 text-right font-medium">Snelste</th>
          {showKop && <th className="py-1 text-right font-medium">Kop</th>}
        </tr>
      </thead>
      <tbody>
        {r.results.map((x) => {
          const kp = kopPct(x);
          return (
            <tr key={x.race} className="border-t border-line">
              <td className="tabular py-1 pr-2">{new Date(x.date).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}</td>
              <td className="py-1 pr-2">
                <button className="text-left hover:underline" onClick={() => go(`/${encodeURIComponent(x.track)}`)}>
                  {x.title ?? x.track} <span className="text-ink-2">· {x.track}</span>
                </button>
                {x.breakaway && <span className="ml-1 rounded bg-accent/15 px-1 font-semibold text-accent">U</span>}
              </td>
              <td className="tabular py-1 text-right">{x.pos}<span className="text-ink-2">/{x.field}</span></td>
              <td className="tabular py-1 text-right">{x.points || "–"}</td>
              <td className="tabular py-1 text-right">{x.fastest != null ? fmtTime(x.fastest) : "–"}</td>
              {showKop && <td className="tabular py-1 text-right">{kp != null ? `${x.group_lead}/${x.laps_known}` : "–"}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
