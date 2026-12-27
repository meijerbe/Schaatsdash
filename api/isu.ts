/**
 * Vercel Function: proxy naar de resultaten-API's van ISU en KNSB (zelfde platform en datamodel).
 *   GET /api/isu?path=/events/2027_NOR_0001/competitions/
 *   GET /api/isu?src=knsb&path=/events/2027_NED_0003/championships/
 * Alleen lees-paden onder /events/ zijn toegestaan. Korte cache bij live wedstrijden.
 */
const UPSTREAM: Record<string, string> = { isu: "https://api.isuresults.eu", knsb: "https://live-api.schaatsen.nl" };
const ALLOWED = /^\/skaters\/\d+\/personal-best\/$|^\/events\/(\?page=\d+|[\w-]+\/(competitions\/(\d+\/(results|personal-bests)\/)?|championships\/([\w-]+\/standings\/)?|schedule\/)?)?$/;

export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const path = q.get("path") ?? "";
  const base = UPSTREAM[q.get("src") ?? "isu"];
  if (!base || !ALLOWED.test(path)) return json({ error: "Pad niet toegestaan" }, 400);
  const res = await fetch(base + path, { headers: { accept: "application/json" } });
  const body = await res.text();
  // Resultaten wijzigen live; kalender en wedstrijdlijsten mogen langer in de cache
  const maxAge = /\/(results|standings)\/$/.test(path) ? 3 : path.endsWith("/competitions/") ? 10 : /personal-bests?\/$/.test(path) ? 3600 : 60;
  return new Response(body, {
    status: res.status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 5}`,
    },
  });
}

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}
