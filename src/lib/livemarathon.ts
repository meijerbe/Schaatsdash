import { bibNr, parseTime } from "./format.js";
import type { RaceSnapshot, Standing } from "./schema";

/**
 * Koppeling met livemarathon.schaatsen.nl. De site is een Meteor-app; de data komt via DDP
 * (Meteor's websocket-protocol). Publicaties (vastgesteld 19-12-2026):
 *   tracks.public                      → collectie "tracks"  (_id = baannaam)
 *   races.inTrack  { trackId }         → collectie "races"   (_id = baannaam)
 *   stand.inTrack  { trackId }         → collectie "stand"   (één document per rijder)
 * Werkt met de globale WebSocket (browser én Node 22+), zonder extra afhankelijkheden.
 */

export const LM_URL = "wss://livemarathon.schaatsen.nl/websocket";

type Doc = Record<string, unknown> & { _id: string };
export type Collections = Map<string, Map<string, Doc>>;

export interface DdpOptions {
  url?: string;
  /** Optioneel: andere abonnementen dan de standaard (banenlijst + race + stand van `track`) */
  subs?: [string, unknown[]][];
  /** Optioneel: ontvangt elk ruw DDP-bericht (debuggen) */
  onRaw?: (dir: "in" | "out", m: unknown) => void;
  track: string;
  onChange: (cols: Collections) => void;
  onStatus?: (s: "connecting" | "connected" | "ready" | "closed" | "error", detail?: string) => void;
}

/** Minimale DDP-client: verbinden, abonneren, collecties bijhouden, automatisch herverbinden. */
export class DdpClient {
  private ws: WebSocket | null = null;
  private cols: Collections = new Map();
  private pendingSubs = new Set<string>();
  private retry = 0;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private o: DdpOptions) {}

  start() {
    this.stopped = false;
    this.open();
    return this;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }

  /** Verbinding opnieuw opbouwen (bv. als de server wel open is maar niets stuurt) */
  restart() { this.ws?.close(); }

  private open() {
    this.o.onStatus?.("connecting");
    const ws = new WebSocket(this.o.url ?? LM_URL);
    this.ws = ws;
    ws.onopen = () => this.send({ msg: "connect", version: "1", support: ["1", "pre2", "pre1"] });
    ws.onerror = () => this.o.onStatus?.("error", "websocket-fout");
    ws.onclose = () => {
      this.o.onStatus?.("closed");
      if (this.stopped) return;
      this.timer = setTimeout(() => this.open(), Math.min(30_000, 1000 * 2 ** this.retry++));
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      this.o.onRaw?.("in", m);
      this.handle(m);
    };
  }

  private send(m: unknown) {
    this.o.onRaw?.("out", m);
    this.ws?.send(JSON.stringify(m));
  }

  private handle(m: Record<string, unknown>) {
    switch (m.msg) {
      case "connected": {
        this.retry = 0;
        this.cols = new Map();
        this.o.onStatus?.("connected");
        const p = { trackId: this.o.track };
        const subs: [string, unknown[]][] = this.o.subs ?? [["tracks.public", []], ["races.inTrack", [p]], ["stand.inTrack", [p]]];
        subs.forEach(([name, params], i) => {
          const id = `s${i}`;
          this.pendingSubs.add(id);
          this.send({ msg: "sub", id, name, params });
        });
        break;
      }
      case "ping":
        this.send({ msg: "pong", ...(m.id ? { id: m.id } : {}) });
        break;
      case "ready":
        (m.subs as string[]).forEach((s) => this.pendingSubs.delete(s));
        if (!this.pendingSubs.size) {
          this.o.onStatus?.("ready");
          this.o.onChange(this.cols);
        }
        break;
      case "nosub":
        this.o.onStatus?.("error", `abonnement geweigerd: ${JSON.stringify(m.error ?? m.id)}`);
        break;
      case "added":
      case "changed":
      case "removed": {
        const col = this.cols.get(m.collection as string) ?? new Map<string, Doc>();
        this.cols.set(m.collection as string, col);
        const id = m.id as string;
        if (m.msg === "removed") col.delete(id);
        else {
          const doc: Doc = { ...(col.get(id) ?? { _id: id }), ...((m.fields as object) ?? {}) };
          for (const k of (m.cleared as string[]) ?? []) delete doc[k];
          col.set(id, doc);
        }
        if (!this.pendingSubs.size) this.o.onChange(this.cols);
        break;
      }
    }
  }
}

const n = (v: unknown) => (v == null || v === "" ? null : Number(String(v).replace(",", ".")));
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
/** Meteor (EJSON) stuurt datums als { $date: ms }; geeft een ISO-string terug. */
const date = (v: unknown): string | null => {
  if (v && typeof v === "object" && "$date" in v) return new Date(Number((v as { $date: number }).$date)).toISOString();
  return str(v);
};

/** Zet de Meteor-collecties om naar het genormaliseerde snapshot-model. */
export function toSnapshot(cols: Collections, track: string): RaceSnapshot | null {
  const race = cols.get("races")?.get(track);
  const info = cols.get("tracks")?.get(track);
  const docs = [...(cols.get("stand")?.values() ?? [])].filter((d) => !d.trackId || d.trackId === track);
  if (!race && !docs.length) return null;

  // Zelfde volgorde als de site: meeste ronden, dan meeste meters (multilus), dan laagste tijd
  docs.sort(
    (a, b) =>
      (n(b.AantalRonden) ?? 0) - (n(a.AantalRonden) ?? 0) ||
      (n(b.Meter) ?? 0) - (n(a.Meter) ?? 0) ||
      (n(a.TijdSort) ?? Infinity) - (n(b.TijdSort) ?? Infinity),
  );
  // Zonder leesbaar nummer toch een eigen nummer, anders vallen rijders samen
  const nrs = new Map(docs.map((d) => d._id).sort().map((id, i) => [id, 9000 + i]));
  const nrOf = (d: Doc) => bibNr(d.Shownummer) ?? bibNr(d.Beennummer) ?? nrs.get(d._id)!;
  const maxLaps = n(docs[0]?.AantalRonden) ?? 0;
  const leaderMs = n(docs[0]?.TijdSort);

  const standings: Standing[] = docs.map((d, i) => {
    const laps = n(d.AantalRonden) ?? 0;
    const ms = n(d.TijdSort);
    const prev = docs[i - 1];
    const lapsDown = maxLaps - laps;
    const gap = i === 0 || lapsDown || ms == null || leaderMs == null ? null : (ms - leaderMs) / 1000;
    const prevMs = prev ? n(prev.TijdSort) : null;
    const d2 = prev && n(prev.AantalRonden) === laps && ms != null && prevMs != null ? (ms - prevMs) / 1000 : null;
    return {
      pos: i + 1,
      nr: nrOf(d),
      name: String(d.Naam ?? ""),
      laps,
      time: ms != null ? ms / 1000 : parseTime(str(d.Tijd)),
      gap,
      lapsDown,
      // De site toont "Verschil" alleen bij een gat van ≥ 1 s naar de rijder ervoor
      diffAhead: d2 != null && d2 >= 1 ? +d2.toFixed(3) : null,
      lastLap: parseTime(str(d.Lap)),
      best: parseTime(str(d.Fastest)),
      points: n(d.Punten),
      finished: d.Finished === true,
      breakaway: n(d.Groep) || undefined,
    };
  });

  const raceDate = date(info?.datumTijd);
  const fastestNr = bibNr(race?.SnelsteRondeBeennummer);
  return {
    capturedAt: new Date().toISOString(),
    source: "live",
    race: {
      track,
      startsAt: raceDate,
      title: str(info?.naam) ? `${track} - ${info!.naam}` : track,
      subtitle: info
        ? [info.categorie, info.competitie, raceDate && new Date(raceDate).toLocaleDateString("nl-NL")].filter(Boolean).join(" - ")
        : null,
      lapsTotal: n(race?.TotaalAantalRonden),
      lapsToGo: n(race?.RondebordRonden),
      duration: parseTime(str(race?.RaceTime)),
      lapLength: n(race?.RondeLengte),
    },
    standings,
    riders: docs.map((d) => ({ nr: nrOf(d), name: String(d.Naam ?? ""), sponsor: str(d.Sponsor) })),
    stats: {
      avgLap: parseTime(str(race?.GemiddeldeRondeTijd)),
      fastestLap:
        race?.SnelsteRondeTijd && fastestNr != null
          ? { time: parseTime(str(race.SnelsteRondeTijd))!, nr: fastestNr, lap: n(race.SnelsteRondeNr) }
          : null,
      started: n(race?.NrRijders),
      active: n(race?.NrRijdersActief),
    },
  };
}

/** Lijst van banen met hun actuele wedstrijd (uit "tracks.public"). */
export function toTracks(cols: Collections) {
  return [...(cols.get("tracks")?.values() ?? [])]
    .map((t) => ({ id: t._id, name: str(t.naam), category: str(t.categorie), date: date(t.datumTijd) }))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/**
 * Eenmalig ophalen: verbinden en wachten tot de data binnen is.
 * Let op: deze server stuurt "ready" vóór de documenten. Daarom wachten we na de laatste
 * wijziging een korte stilte af (en minstens tot er rijders binnen zijn) voordat we teruggeven.
 */
export function fetchOnce(track: string, timeoutMs = 8000, url?: string): Promise<RaceSnapshot> {
  return new Promise((resolve, reject) => {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let last: Collections = new Map();
    const finish = () => {
      clearTimeout(t);
      clearTimeout(quiet);
      c.stop();
      const s = toSnapshot(last, track);
      const counts = [...last].map(([k, v]) => `${k}:${v.size}`).join(", ") || "geen data";
      s ? resolve(s) : reject(new Error(`Geen wedstrijd gevonden voor baan "${track}" (${counts})`));
    };
    const c = new DdpClient({
      url,
      track,
      onChange: (cols) => {
        last = cols;
        clearTimeout(quiet);
        // Lange pauze zolang er nog geen stand is, daarna kort
        quiet = setTimeout(finish, cols.get("stand")?.size ? 400 : 1500);
      },
    });
    const t = setTimeout(finish, timeoutMs);
    c.start();
  });
}

/** Debug: verbind en verzamel de ruwe DDP-berichten gedurende `ms` milliseconden. */
export function debugLog(track: string, ms = 5000, url?: string): Promise<unknown[]> {
  return new Promise((resolve) => {
    const log: unknown[] = [];
    const c = new DdpClient({
      url, track, onChange: () => {},
      onRaw: (dir, m) => {
        const mm = m as Record<string, unknown>;
        // Documenten inkorten; tracks zijn er veel
        if (mm.collection === "tracks") return;
        log.push({ dir, ...mm, fields: mm.fields ? Object.keys(mm.fields as object) : undefined });
      },
    }).start();
    setTimeout(() => { c.stop(); resolve(log.slice(0, 80)); }, ms);
  });
}

/** Alleen de banenlijst met hun (komende of laatste) wedstrijd ophalen. */
export function fetchTracks(timeoutMs = 8000, url?: string): Promise<ReturnType<typeof toTracks>> {
  return new Promise((resolve, reject) => {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let last: Collections = new Map();
    const finish = () => {
      clearTimeout(t); clearTimeout(quiet); c.stop();
      const list = toTracks(last);
      list.length ? resolve(list) : reject(new Error("Geen banen ontvangen"));
    };
    const c = new DdpClient({
      url, track: "", subs: [["tracks.public", []]],
      onChange: (cols) => { last = cols; clearTimeout(quiet); quiet = setTimeout(finish, cols.get("tracks")?.size ? 400 : 1500); },
    });
    const t = setTimeout(finish, timeoutMs);
    c.start();
  });
}
