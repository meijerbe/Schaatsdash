/**
 * sd-recorder — neemt livemarathon.schaatsen.nl-wedstrijden op in schema `schaatsdash`.
 *
 * Wordt elke minuut aangeroepen door pg_cron (job "schaatsdash-recorder") met header x-recorder-token.
 * Per aanroep: verbind via DDP (Meteor-websocket), kijk welke banen nu een wedstrijd hebben
 * (start −45 min tot +4 uur), abonneer op hun race en stand, en schrijf ±115 s lang elke 3 s weg:
 *   races (metadata), riders, passages (per rijder per ronde), standings (ruwe stand per kopronde).
 * Geen actieve wedstrijd → stopt direct.
 *
 * De aanroepen overlappen bewust: bij drukte doet de bron er 20 s tot ruim een minuut over voordat een nieuwe
 * verbinding gegevens krijgt. Zo loopt er altijd nog een oudere die al warm is. Alle schrijfacties zijn idempotent.
 *
 * Let op: deze Meteor-server stuurt "ready" vóór de documenten; daarom wordt op interval
 * weggeschreven in plaats van op "ready".
 */
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const WS_URL = "wss://livemarathon.schaatsen.nl/websocket";
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const RUN_MS = 115_000; // ruim onder de grens van de runtime (150 s)
const FLUSH_MS = 3_000;
const BEFORE_MS = 45 * 60_000;
const AFTER_MS = 4 * 3600_000;

type Doc = Record<string, unknown> & { _id: string };
type Cols = Map<string, Map<string, Doc>>;

const n = (v: unknown) => {
  if (v == null || v === "") return null;
  const x = Number(String(v).replace(",", "."));
  return Number.isFinite(x) ? x : null;
};
// Rugnummer als geheel getal; bij ontbreken of tekst ("12a") een stabiel nummer vanaf 9000
const nrOf = (d: Doc, i: number) => {
  const x = n(d.Shownummer) ?? n(d.Beennummer);
  return x != null && Number.isInteger(x) ? x : 9000 + i;
};
// Pupillen en junioren worden niet opgeslagen (zelfde patroon als kolom races.youth)
const YOUTH = /pupil|junior|\bjun\b|jeugd|\bkids\b|welpen/i;
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const date = (v: unknown): string | null =>
  v && typeof v === "object" && "$date" in (v as object) ? new Date(Number((v as { $date: number }).$date)).toISOString() : str(v);
function parseTime(raw: unknown): number | null {
  const s = str(raw)?.trim().replace(",", ".");
  if (!s) return null;
  const parts = s.split(":");
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((a, p) => a * 60 + Number(p), 0);
}

Deno.serve(async (req) => {
  const token = req.headers.get("x-recorder-token");
  const [cfg] = await sql`select value from schaatsdash.config where key = 'recorder_token'`;
  if (!token || token !== cfg?.value) return new Response("forbidden", { status: 403 });
  // ?track=Breda: neem die baan op, ongeacht het tijdvak (handmatig/test/achteraf vastleggen)
  const forced = new URL(req.url).searchParams.get("track");
  try {
    if (!forced) {
      // Meteen antwoorden: pg_net wacht niet zo lang. Het resultaat staat in de functielogs.
      EdgeRuntime.waitUntil(record(null).then((s) => console.log(JSON.stringify(s)), (e) => console.error(String(e))));
      return Response.json({ started: true });
    }
    return Response.json(await record(forced));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});

function record(forced: string | null): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const cols: Cols = new Map();
    const dirty = new Set<string>();
    const active = new Set<string>();
    const peak = new Map<string, number>(); // verste kopronde die al is opgeslagen
    const fresh = new Set<string>(); // race_keys waarvan de stand aantoonbaar niet meer van de vorige race is
    const stats = { tracks: [] as string[], passages: 0, flushes: 0, errors: [] as string[] };
    let subId = 0;
    let decided = false;
    let decideTimer: ReturnType<typeof setTimeout> | undefined;
    let flushing = Promise.resolve();
    let done = false;
    const ws = new WebSocket(WS_URL);
    const send = (m: unknown) => ws.send(JSON.stringify(m));
    const sub = (name: string, params: unknown[]) => send({ msg: "sub", id: `s${subId++}`, name, params });

    const finish = async () => {
      if (done) return;
      done = true;
      clearInterval(flushTimer);
      clearTimeout(decideTimer);
      clearTimeout(stopTimer);
      try { ws.close(); } catch { /* al dicht */ }
      await flushing;
      await flush().catch((e) => stats.errors.push(String(e)));
      resolve(stats);
    };

    // Na ±2 s weten we de banenlijst: kies de actieve wedstrijden
    const decide = () => {
      if (decided || done) return;
      // Banenlijst nog niet binnen (trage of haperende bron): blijven wachten in plaats van de minuut overslaan
      if (!cols.get("tracks")?.size && !(forced && forced !== "*")) {
        decideTimer = setTimeout(decide, 1_000);
        return;
      }
      decided = true;
      const now = Date.now();
      // "*" = alle banen (eenmalig vastleggen van de laatste eindstand per baan)
      if (forced && forced !== "*") active.add(forced);
      else for (const t of cols.get("tracks")?.values() ?? []) {
        if (forced === "*") { active.add(t._id); continue; }
        const d = date(t.datumTijd);
        if (!d) continue;
        const start = Date.parse(d);
        if (now >= start - BEFORE_MS && now <= start + AFTER_MS) active.add(t._id);
      }
      stats.tracks = [...active];
      if (!active.size) return void finish();
      for (const track of active) {
        sub("races.inTrack", [{ trackId: track }]);
        sub("stand.inTrack", [{ trackId: track }]);
      }
      // Handmatig vastleggen: een korte opname volstaat
      if (forced) setTimeout(() => void finish(), forced === "*" ? 25_000 : 10_000);
    };

    ws.onopen = () => send({ msg: "connect", version: "1", support: ["1", "pre2", "pre1"] });
    ws.onerror = () => stats.errors.push("websocket-fout");
    ws.onclose = () => void finish();
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.msg === "connected") sub("tracks.public", []);
      else if (m.msg === "ping") send({ msg: "pong", ...(m.id ? { id: m.id } : {}) });
      else if (m.msg === "added" || m.msg === "changed" || m.msg === "removed") {
        const col = cols.get(m.collection) ?? new Map<string, Doc>();
        cols.set(m.collection, col);
        if (m.msg === "removed") col.delete(m.id);
        else {
          const doc: Doc = { ...(col.get(m.id) ?? { _id: m.id }), ...(m.fields ?? {}) };
          for (const k of m.cleared ?? []) delete doc[k];
          col.set(m.id, doc);
        }
        const track = m.collection === "races" ? m.id : m.collection === "stand" ? str(col.get(m.id)?.trackId) : null;
        if (track && active.has(track)) dirty.add(track);
      }
    };

    async function flush() {
      const tracks = [...dirty];
      dirty.clear();
      for (const track of tracks) {
        try { await flushTrack(track); } catch (e) { stats.errors.push(`${track}: ${(e as Error).message}`); }
      }
      stats.flushes++;
    }

    async function flushTrack(track: string) {
      const info = cols.get("tracks")?.get(track);
      const race = cols.get("races")?.get(track);
      const docs = [...(cols.get("stand")?.values() ?? [])].filter((d) => d.trackId === track);
      const startsAt = date(info?.datumTijd);
      if (!startsAt || !docs.length) return;
      const raceKey = `${track}|${startsAt}`;

      // Zonder naam of nummer: ronden + tijd in ms is genoeg om een oude stand te herkennen
      const sig = (d: Doc) => `${d.AantalRonden}|${d.TijdSort}`;
      const ridden = (l: Doc[]) => l.filter((d) => (n(d.AantalRonden) ?? 0) > 0 && d.TijdSort != null).map(sig);
      const skipKey = `overgeslagen:${track}`;

      if (YOUTH.test([info?.naam, info?.categorie, info?.competitie].map((x) => str(x) ?? "").join(" "))) {
        const sigs = ridden(docs);
        if (sigs.length) {
          await sql`insert into schaatsdash.config (key, value) values (${skipKey}, ${JSON.stringify(sigs)})
            on conflict (key) do update set value = excluded.value`;
        }
        return;
      }

      // De baan krijgt eerst de naam van de volgende wedstrijd en pas later een lege stand. Zolang er nog
      // rijders in staan met exact dezelfde ronden en tijd als in de vorige race, is dit de oude stand.
      if (!fresh.has(raceKey)) {
        const [[prev], [skipped]] = await Promise.all([
          sql`select data -> 'stand' as stand from schaatsdash.standings
            where race_key like ${track + "|%"} and race_key <> ${raceKey}
            order by captured_at desc limit 1`,
          sql`select value from schaatsdash.config where key = ${skipKey}`,
        ]);
        const old = new Set([...ridden((prev?.stand ?? []) as Doc[]), ...(JSON.parse(skipped?.value ?? "[]") as string[])]);
        if (ridden(docs).some((x) => old.has(x))) return;
        const [top] = await sql`select max(leader_lap) as lap from schaatsdash.standings where race_key = ${raceKey}`;
        peak.set(raceKey, Number(top?.lap ?? 0));
        fresh.add(raceKey);
      }

      // Bij een storing maakt de bron de stand soms leeg midden in de race: niet opslaan
      const lead = Math.max(0, ...docs.map((d) => n(d.AantalRonden) ?? 0));
      if ((peak.get(raceKey) ?? 0) >= 10 && lead < peak.get(raceKey)! - 3) return;
      peak.set(raceKey, Math.max(lead, peak.get(raceKey) ?? 0));

      await sql`
        insert into schaatsdash.races ${sql({
          race_key: raceKey, track, title: str(info?.naam), category: str(info?.categorie),
          competition: str(info?.competitie), starts_at: startsAt,
          laps_total: n(race?.TotaalAantalRonden), lap_length: n(race?.RondeLengte), updated_at: new Date().toISOString(),
        })}
        on conflict (race_key) do update set
          title = excluded.title, category = excluded.category, competition = excluded.competition,
          laps_total = coalesce(excluded.laps_total, races.laps_total), lap_length = coalesce(excluded.lap_length, races.lap_length), updated_at = excluded.updated_at`;

      const ids = new Map([...docs].sort((a, b) => a._id.localeCompare(b._id)).map((d, i) => [d._id, nrOf(d, i)]));
      const riders = docs.map((d) => ({
        race_key: raceKey, nr: ids.get(d._id)!, name: str(d.Naam),
        sponsor: str(d.Sponsor), relatienummer: str(d.Relatienummer),
      }));
      await sql`
        insert into schaatsdash.riders ${sql(riders)}
        on conflict (race_key, nr) do update set name = excluded.name, sponsor = excluded.sponsor, relatienummer = excluded.relatienummer`;

      // Volgorde zoals de site: meeste ronden, meeste meters, laagste tijd → positie
      const sorted = [...docs].sort((a, b) =>
        (n(b.AantalRonden) ?? 0) - (n(a.AantalRonden) ?? 0) || (n(b.Meter) ?? 0) - (n(a.Meter) ?? 0) ||
        (n(a.TijdSort) ?? Infinity) - (n(b.TijdSort) ?? Infinity));
      const passages = sorted
        .map((d, i) => ({
          race_key: raceKey, nr: ids.get(d._id)!, lap: n(d.AantalRonden) ?? 0,
          time_s: n(d.TijdSort) != null ? n(d.TijdSort)! / 1000 : parseTime(d.Tijd), lap_s: parseTime(d.Lap), pos: i + 1,
        }))
        .filter((p) => p.lap > 0);
      if (passages.length) {
        // Een passage verandert niet meer: eerste waarneming (met positie direct na passage) blijft staan
        const res = await sql`insert into schaatsdash.passages ${sql(passages)} on conflict (race_key, nr, lap) do nothing`;
        stats.passages += res.count;
      }

      const leaderLap = Math.max(0, ...passages.map((p) => p.lap));
      const data = { tracks: info, races: race ?? null, stand: docs };
      await sql`
        insert into schaatsdash.standings ${sql({ race_key: raceKey, leader_lap: leaderLap, captured_at: new Date().toISOString(), data: sql.json(data) })}
        on conflict (race_key, leader_lap) do update set captured_at = excluded.captured_at, data = excluded.data
          where jsonb_array_length(excluded.data -> 'stand') >= jsonb_array_length(standings.data -> 'stand')`;
    }

    const flushTimer = setInterval(() => {
      flushing = flushing.then(flush).catch((e) => { stats.errors.push(String(e)); });
    }, FLUSH_MS);
    decideTimer = setTimeout(decide, 2_000);
    const stopTimer = setTimeout(() => void finish(), RUN_MS);
  });
}
