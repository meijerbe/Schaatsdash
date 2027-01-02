import { useMemo, useState } from "react";
import {
  createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel,
  useReactTable, type SortingState,
} from "@tanstack/react-table";
import { ArrowDownUp, Download, Star } from "lucide-react";
import type { RaceModel } from "@/lib/hooks";
import type { Standing } from "@/lib/schema";
import { bib, cn, fmtGap, fmtTime } from "@/lib/format";
import { Button, Card, Delta } from "./ui";
import { GROUP_COLOR } from "./LiveView";

type Row = Standing & { sponsor: string; group: string; kind: string; delta: number };
const col = createColumnHelper<Row>();

export function StandView({ m, follow, onToggleFollow }: {
  m: RaceModel; follow: Set<number>; onToggleFollow: (nr: number) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [q, setQ] = useState("");

  const data = useMemo<Row[]>(
    () =>
      m.current!.standings.map((s) => {
        const g = m.groupOf.get(s.nr);
        return { ...s, sponsor: m.sponsorOf.get(s.nr) ?? "", group: g?.label ?? "", kind: g?.kind ?? "", delta: m.posDelta.get(s.nr) ?? 0 };
      }),
    [m],
  );

  const hasBest = data.some((r) => r.best != null);
  const hasPoints = data.some((r) => (r.points ?? 0) > 0);

  const columns = useMemo(
    () => [
      col.display({
        id: "follow",
        header: "",
        cell: (c) => (
          <button aria-label={follow.has(c.row.original.nr) ? "Niet meer volgen" : "Volgen"} onClick={() => onToggleFollow(c.row.original.nr)}
            className={follow.has(c.row.original.nr) ? "text-accent" : "text-ink-2 hover:text-ink"}>
            <Star className={cn("size-4", follow.has(c.row.original.nr) && "fill-current")} />
          </button>
        ),
      }),
      col.accessor("pos", { header: "Pl" }),
      col.accessor("delta", { header: "±", cell: (c) => <Delta value={c.getValue()} /> }),
      col.accessor("nr", { header: "Nr", cell: (c) => bib(c.getValue()) }),
      col.accessor("name", {
        header: "Naam",
        cell: (c) => (
          <span className="font-medium">
            {c.getValue()}
            {c.row.original.breakaway ? <span className="ml-1.5 rounded bg-accent px-1 text-[10px] font-bold text-white" title="Officiële uitloper (jury)">U{c.row.original.breakaway}</span> : null}
          </span>
        ),
      }),
      col.accessor("sponsor", { header: "Ploeg", cell: (c) => <span className="text-ink-2">{c.getValue()}</span> }),
      col.accessor("group", {
        header: "Groep",
        cell: (c) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2 rounded-full" style={{ background: GROUP_COLOR[c.row.original.kind as keyof typeof GROUP_COLOR] }} />
            {c.getValue()}
          </span>
        ),
      }),
      col.accessor("laps", { header: "Rnd" }),
      col.accessor("time", { header: "Tijd", cell: (c) => fmtTime(c.getValue()) }),
      col.accessor((r) => (r.lapsDown ? 10_000 * r.lapsDown : r.gap ?? 0), {
        id: "gap",
        header: "Achter",
        cell: (c) => (c.row.original.lapsDown ? `${c.row.original.lapsDown} rnd` : c.row.original.gap ? fmtGap(c.row.original.gap) : ""),
      }),
      col.accessor("lastLap", { header: "Ronde", cell: (c) => fmtTime(c.getValue()) }),
      ...(hasBest ? [col.accessor((r) => r.best ?? null, { id: "best", header: "Snelst", cell: (c) => fmtTime(c.getValue()) })] : []),
      ...(hasPoints ? [col.accessor((r) => r.points ?? 0, { id: "points", header: "Punten", cell: (c) => c.getValue() || "" })] : []),
    ],
    [follow, onToggleFollow, hasBest, hasPoints],
  );

  const table = useReactTable({
    data, columns, state: { sorting, globalFilter: q },
    onSortingChange: setSorting, onGlobalFilterChange: setQ,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <Card className="p-0!">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Zoek rijder, nummer of ploeg…"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none focus:border-accent"
        />
        <Button variant="outline" onClick={() => exportCsv(m)}><Download className="size-4" />CSV</Button>
        <Button variant="outline" onClick={() => exportJson(m)}><Download className="size-4" />JSON</Button>
      </div>
      <div className="overflow-x-auto">
        <table className="tabular w-full text-sm">
          <thead className="sticky top-0 bg-surface text-left text-xs text-ink-2">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => (
                  <th key={h.id} className="px-3 py-2 font-semibold">
                    {h.column.getCanSort() && h.id !== "follow" ? (
                      <button onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 hover:text-ink">
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <ArrowDownUp className="size-3 opacity-50" />
                      </button>
                    ) : flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row, i, rows) => {
              const breakAbove = i > 0 && rows[i - 1].original.group !== row.original.group && !sorting.length;
              return (
                <tr key={row.id} className={cn("border-t border-line", breakAbove && "border-t-2 border-t-ink-2/40", follow.has(row.original.nr) && "bg-accent/10")}>
                  {row.getVisibleCells().map((c) => <td key={c.id} className="whitespace-nowrap px-3 py-2">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function download(name: string, body: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const slug = (m: RaceModel) => `${m.current!.race.track}-${m.current!.race.title}`.replace(/[^\w-]+/g, "_");

/** Alle vastgelegde standen als lange tabel: één rij per rijder per snapshot. */
function exportCsv(m: RaceModel) {
  const head = "capturedAt,track,pos,nr,name,sponsor,laps,time_s,gap_s,laps_down,diff_ahead_s,last_lap_s,best_lap_s,points";
  const lines = m.snapshots.flatMap((s) =>
    s.standings.map((r) =>
      [s.capturedAt, s.race.track, r.pos, bib(r.nr), `"${r.name}"`, `"${m.sponsorOf.get(r.nr) ?? ""}"`, r.laps, r.time ?? "", r.gap ?? "", r.lapsDown, r.diffAhead ?? "", r.lastLap ?? "", r.best ?? "", r.points ?? ""].join(","),
    ),
  );
  download(`${slug(m)}.csv`, [head, ...lines].join("\n"), "text/csv");
}

function exportJson(m: RaceModel) {
  download(`${slug(m)}.json`, JSON.stringify(m.snapshots, null, 2), "application/json");
}
