/**
 * sd-read — publieke, alleen-lezen toegang tot schema `schaatsdash`.
 *   GET ?track=Breda     → laatste opgenomen wedstrijd op die baan (race, rijders, passages, laatste stand)
 *   GET ?race=<key>      → specifieke wedstrijd
 *   GET ?list=1          → laatste 100 opgenomen wedstrijden
 *   GET ?season[=2026][&cat=…] → seizoensoverzicht per rijder (schaatsdash.season_stats)
 */
import postgres from "npm:postgres@3.4.5";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };
const json = (d: unknown, status = 200, maxAge = 10) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { ...CORS, "content-type": "application/json", "cache-control": `public, max-age=${maxAge}` },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const q = new URL(req.url).searchParams;
  try {
    if (q.get("season") != null) {
      // Seizoen loopt van 1 juli; ?season=2026 → vanaf 2026-07-01. Optioneel ?cat=Topdivisie Mannen
      const now = new Date();
      const y = Number(q.get("season")) || (now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1);
      const from = `${y}-07-01T00:00:00Z`;
      const cat = q.get("cat") || null;
      const [[{ riders }], [{ cats }]] = await Promise.all([
        sql`select schaatsdash.season_stats(${from}::timestamptz, ${cat}) as riders`,
        sql`select schaatsdash.season_categories(${from}::timestamptz) as cats`,
      ]);
      return json({ season: y, category: cat, categories: cats, riders }, 200, 120);
    }
    if (q.get("list")) {
      const rows = await sql`
        select r.race_key, r.track, r.title, r.category, r.competition, r.starts_at, r.laps_total,
               (select count(*) from schaatsdash.riders x where x.race_key = r.race_key)::int as riders,
               (select max(lap) from schaatsdash.valid_passages p where p.race_key = r.race_key) as laps_recorded
        from schaatsdash.races r where not r.youth order by r.starts_at desc limit 100`;
      return json(rows, 200, 60);
    }

    let key = q.get("race");
    const track = q.get("track");
    if (!key && track) {
      const [r] = await sql`select race_key from schaatsdash.races where track = ${track} and not youth order by starts_at desc limit 1`;
      key = r?.race_key ?? null;
    }
    if (!key) return json({ error: "Geen opgenomen wedstrijd" }, 404);

    const [race] = await sql`select * from schaatsdash.races where race_key = ${key} and not youth`;
    if (!race) return json({ error: "Onbekende wedstrijd" }, 404);
    const [riders, passages, [standing]] = await Promise.all([
      sql`select nr, name, sponsor, relatienummer from schaatsdash.riders where race_key = ${key}`,
      sql`select nr, lap, time_s, lap_s, pos from schaatsdash.valid_passages where race_key = ${key} order by lap, time_s`,
      sql`select leader_lap, captured_at, data from schaatsdash.valid_standings where race_key = ${key} order by leader_lap desc limit 1`,
    ]);
    return json({ race, riders, passages, standing: standing ?? null });
  } catch (e) {
    return json({ error: (e as Error).message }, 500, 0);
  }
});
