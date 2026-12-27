import { useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { listEvents, SRC, TAG_LABEL, type IsuEvent, type Src } from "@/lib/isu";
import { fetchTracks } from "@/lib/livemarathon";
import { cn } from "@/lib/format";
import { Card, CardTitle, Pill } from "./ui";

interface Item {
  key: string;
  kind: "marathon" | Src;
  start: Date;
  end: Date;
  title: string;
  where: string;
  tags: string[];
  href: string;
}

type Tracks = Awaited<ReturnType<typeof fetchTracks>>;

async function loadTracks(): Promise<Tracks> {
  // Rechtstreeks via websocket; anders via de API-route
  try {
    return await fetchTracks(6000, import.meta.env.VITE_LM_WS_URL || undefined);
  } catch {
    const r = await fetch("/api/race?tracks=1");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
}

const DAY = 86_400_000;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/**
 * Kalender: KNSB-marathons (livemarathon, per baan de ingeplande of laatste wedstrijd) en
 * ISU-evenementen (wereldbeker, EK, WK, junioren) en KNSB-langebaan (NK's). Komend + afgelopen twee weken.
 */
export function CalendarView({ go }: { go: (hash: string) => void }) {
  const [isu, setIsu] = useState<IsuEvent[] | null>(null);
  const [knsb, setKnsb] = useState<IsuEvent[] | null>(null);
  const [tracks, setTracks] = useState<Tracks | null>(null);
  const [err, setErr] = useState<string[]>([]);

  useEffect(() => {
    listEvents("isu").then(setIsu, (e: Error) => setErr((x) => [...x, `ISU: ${e.message}`]));
    listEvents("knsb").then(setKnsb, (e: Error) => setErr((x) => [...x, `KNSB: ${e.message}`]));
    loadTracks().then(setTracks, (e: Error) => setErr((x) => [...x, `Marathon: ${e.message}`]));
  }, []);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const [src, e] of [...(isu ?? []).map((e) => ["isu", e] as const), ...(knsb ?? []).map((e) => ["knsb", e] as const)]) {
      if (e.isCancelled) continue;
      out.push({
        key: `${src}-${e.isuId}`, kind: src, start: new Date(e.start), end: new Date(new Date(e.end).getTime() + DAY - 1),
        title: e.name, where: `${e.track.city} (${e.track.country})`,
        tags: e.tags.filter((t) => TAG_LABEL[t] && t !== "senior").map((t) => TAG_LABEL[t]),
        href: `/${src}/${e.isuId}`,
      });
    }
    for (const t of tracks ?? []) {
      if (!t.date) continue;
      const d = new Date(t.date);
      out.push({
        key: `lm-${t.id}`, kind: "marathon", start: d, end: new Date(d.getTime() + 3 * 3600_000),
        title: t.name ?? t.id, where: t.id, tags: t.category ? [t.category] : [], href: `/${encodeURIComponent(t.id)}`,
      });
    }
    return out.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [isu, knsb, tracks]);

  const today = startOfToday().getTime();
  const now = Date.now();
  const live = items.filter((i) => i.start.getTime() <= now && i.end.getTime() >= now);
  const upcoming = items.filter((i) => i.start.getTime() > now).slice(0, 25);
  const recent = items.filter((i) => i.end.getTime() < now && i.end.getTime() > today - 14 * DAY).reverse();

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {err.length > 0 && <Card className="text-sm text-bad lg:col-span-2">{err.join(" · ")}</Card>}
      <Card className="lg:row-span-2">
        <CardTitle right={<CalendarDays className="size-4 text-ink-2" />}>Komende wedstrijden</CardTitle>
        {!isu && !knsb && !tracks && <p className="text-sm text-ink-2">Laden…</p>}
        {live.length > 0 && (
          <>
            <h3 className="mb-1 text-xs font-semibold uppercase text-good">Nu bezig</h3>
            <List items={live} go={go} live />
          </>
        )}
        <List items={upcoming} go={go} />
        <p className="mt-3 text-xs text-ink-2">
          Marathons: per baan alleen de wedstrijd die livemarathon.schaatsen.nl al heeft klaargezet (vaak pas kort vooraf).
          ISU en KNSB-langebaan: seizoenskalender van hun live-uitslagen.
        </p>
      </Card>
      <Card>
        <CardTitle>Afgelopen twee weken</CardTitle>
        {recent.length ? <List items={recent} go={go} /> : <p className="text-sm text-ink-2">Geen.</p>}
      </Card>
    </div>
  );
}

function List({ items, go, live }: { items: Item[]; go: (h: string) => void; live?: boolean }) {
  return (
    <ul className="mb-2 grid gap-1">
      {items.map((i) => (
        <li key={i.key}>
          <button onClick={() => go(i.href)} className={cn("grid w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2", live && "bg-good/10")}>
            <span className="tabular text-sm">
              {i.start.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}
              {i.kind === "marathon" && <span className="block text-xs text-ink-2">{i.start.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{i.title}</span>
              <span className="block truncate text-xs text-ink-2">{i.where}{i.tags.length ? ` · ${i.tags.join(" · ")}` : ""}</span>
            </span>
            {live ? <Pill tone="live">Live</Pill> : <Pill>{i.kind === "marathon" ? "Marathon" : SRC[i.kind].label}</Pill>}
          </button>
        </li>
      ))}
    </ul>
  );
}
