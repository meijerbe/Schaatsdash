/**
 * Vercel Function: doorkomsten van de race waarin een rijder zijn PR reed.
 *   GET /api/pr?src=knsb&dist=ID_5000&cat=M&skaters=39:Huizinga,28:Bosker
 * De bron geeft bij een PR wel datum, baan en tijd, maar geen ronden. Daarom: evenement op die baan en datum zoeken
 * (KNSB en ISU), dan de uitslag van die afstand, dan de rijder op achternaam én eindtijd. Geen treffer = weglaten.
 */
const BASE = { isu: "https://api.isuresults.eu", knsb: "https://live-api.schaatsen.nl" } as const;
type Src = keyof typeof BASE;
interface Ev { isuId: string; start: string; end: string; track: { id: number }; isCancelled: boolean }
interface Pb { distance: string; time: string | null; date: string | null; track: { id: number; city: string; altitude: number | null } | null }
interface Comp { scheduleNumber: number; distance: { identifier: string }; category: string }
interface Res { competitor: { skater?: { lastName: string } }; status: number | null; time: string | null; laps: { number: number; passageTime: string }[] }

const DAY = 86_400_000;
const sec = (t: string | null) => (t ? t.split(":").reduce((s, p) => s * 60 + Number(p), 0) : null);
const norm = (s: string) => s.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase();

export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const src = q.get("src") ?? "", dist = q.get("dist") ?? "", cat = q.get("cat") ?? "";
  const list = (q.get("skaters") ?? "").split(",").map((s) => s.split(":"));
  if (!(src in BASE) || !/^ID_\d{3,5}$/.test(dist) || !/^[MF]$/.test(cat) || !list.length || list.length > 60 || list.some(([id, n]) => !/^\d+$/.test(id) || !n))
    return json({ error: "Ongeldige aanvraag" }, 400, 0);

  // Eén aanvraag deelt alle opzoekingen, met hooguit 6 tegelijk naar de bron
  const cache = new Map<string, Promise<unknown>>();
  let busy = 0; const queue: (() => void)[] = [];
  let failed = false;
  const get = <T>(url: string): Promise<T | null> => {
    const run = async () => {
      if (busy >= 6) await new Promise<void>((r) => queue.push(r));
      busy++;
      try {
        const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) { if (r.status >= 500 || r.status === 429) failed = true; return null; }
        return await r.json();
      } catch { failed = true; return null; } finally { busy--; queue.shift()?.(); }
    };
    if (!cache.has(url)) cache.set(url, run());
    return cache.get(url) as Promise<T | null>;
  };

  const pbs = (await Promise.all(list.map(async ([id, name]) => {
    const pb = (await get<Pb[]>(`${BASE[src as Src]}/skaters/${id}/personal-best/`))?.find((p) => p.distance === dist);
    return pb?.time && pb.date && pb.track ? { id: Number(id), name: norm(name), pb } : null;
  }))).filter((x) => x != null);
  if (!pbs.length) return json([], 200, failed ? 60 : 3600);

  const oldest = Math.min(...pbs.map((p) => Date.parse(p.pb.date!))) - DAY;
  const events = async (s: Src) => {
    const out: Ev[] = [];
    for (let page = 1; page <= 12; page++) {
      const r = await get<{ next: string | null; results: Ev[] }>(`${BASE[s]}/events/?page=${page}`);
      if (!r) break;
      out.push(...r.results);
      if (!r.next || r.results.every((e) => Date.parse(e.end) < oldest)) break;
    }
    return out;
  };
  const cal = (await Promise.all((Object.keys(BASE) as Src[]).map(async (s) => (await events(s)).map((e) => ({ s, e }))))).flat();

  const found = await Promise.all(pbs.map(async ({ id, name, pb }) => {
    const d = Date.parse(pb.date!), t = Math.round(sec(pb.time)! * 100);
    // Een dag speling: de PR-datum en het evenement kunnen in verschillende tijdzones staan
    for (const { s, e } of cal.filter(({ e }) => !e.isCancelled && e.track?.id === pb.track!.id && d >= Date.parse(e.start) - DAY && d <= Date.parse(e.end) + DAY)) {
      const comps = (await get<Comp[]>(`${BASE[s]}/events/${e.isuId}/competitions/`)) ?? [];
      for (const c of comps.filter((c) => c.distance?.identifier === dist && c.category === cat)) {
        const r = (await get<Res[]>(`${BASE[s]}/events/${e.isuId}/competitions/${c.scheduleNumber}/results/`))
          ?.find((r) => r.competitor.skater && norm(r.competitor.skater.lastName) === name && r.time && Math.abs(Math.floor(sec(r.time)! * 100 + 1e-6) - t) <= 1);
        const laps = r?.laps.map((l) => sec(l.passageTime));
        if (laps?.length && laps.every((x) => x != null)) return { skaterId: id, time: sec(pb.time), date: pb.date, city: pb.track!.city, altitude: pb.track!.altitude, passages: laps };
      }
    }
    // Geen ronden gevonden: wel waar en wanneer het PR gereden is
    return { skaterId: id, time: sec(pb.time), date: pb.date, city: pb.track!.city, altitude: pb.track!.altitude, passages: null };
  }));
  return json(found, 200, failed ? 60 : 21_600);
}

function json(data: unknown, status: number, maxAge: number) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": maxAge ? `s-maxage=${maxAge}, stale-while-revalidate=86400` : "no-store" },
  });
}
