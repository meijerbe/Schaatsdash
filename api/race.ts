/**
 * Vercel Function (Node 22+): fallback als de browser niet rechtstreeks met de websocket van
 * livemarathon.schaatsen.nl kan verbinden. Verbindt kort via DDP, haalt de stand op en sluit.
 *   GET /api/race?baan=Breda  →  RaceSnapshot (JSON)
 */
import { debugLog, fetchOnce, fetchTracks } from "../src/lib/livemarathon.js";

export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  if (q.get("tracks") === "1") {
    try {
      return json(await fetchTracks(8000, process.env.LIVEMARATHON_WS_URL), 200, { "cache-control": "s-maxage=60, stale-while-revalidate=300" });
    } catch (e) {
      return json({ error: (e as Error).message }, 502);
    }
  }
  const baan = q.get("baan");
  if (!baan) return json({ error: "Parameter 'baan' ontbreekt" }, 400);
  if (new URL(req.url).searchParams.get("debug") === "1") {
    return json(await debugLog(baan, 5000, process.env.LIVEMARATHON_WS_URL), 200);
  }
  try {
    const snap = await fetchOnce(baan, 8000, process.env.LIVEMARATHON_WS_URL);
    return json(snap, 200, { "cache-control": "s-maxage=3, stale-while-revalidate=5" });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}

function json(data: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}
