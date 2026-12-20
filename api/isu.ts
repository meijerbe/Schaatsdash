/**
 * Vercel Function: proxy naar de openbare ISU-resultaten-API (api.isuresults.eu).
 *   GET /api/isu?path=/events/2027_NOR_0001/competitions/
 * Alleen lees-paden onder /events/ zijn toegestaan. Korte cache bij live wedstrijden.
 */
const UPSTREAM = "https://api.isuresults.eu";
const ALLOWED = /^\/events\/(\?page=\d+|[\w-]+\/(competitions\/(\d+\/results\/)?|schedule\/)?)?$/;

export async function GET(req: Request): Promise<Response> {
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (!ALLOWED.test(path)) return json({ error: "Pad niet toegestaan" }, 400);
  const res = await fetch(UPSTREAM + path, { headers: { accept: "application/json" } });
  const body = await res.text();
  // Resultaten wijzigen live; kalender en wedstrijdlijsten mogen langer in de cache
  const maxAge = path.includes("/results/") ? 3 : 60;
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
