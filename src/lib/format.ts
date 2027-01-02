/** "22:57.134" | "1:02:03.4" | "29.356" → seconden. Leeg of onleesbaar → null. */
export function parseTime(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = raw.trim().replace(",", ".");
  if (!s) return null;
  const parts = s.split(":");
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** seconden → "22:57.1" of "29.36" */
export function fmtTime(sec: number | null | undefined, decimals = 3): string {
  if (sec == null || !Number.isFinite(sec)) return "–";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = s.toFixed(decimals).padStart(decimals ? decimals + 3 : 2, "0");
  if (h) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  if (m) return `${m}:${ss}`;
  return s.toFixed(decimals);
}

export function fmtGap(sec: number | null | undefined): string {
  if (sec == null) return "–";
  return `+${sec.toFixed(sec < 10 ? 2 : 1)}`;
}

/** Rondetijd → km/u, uitgaande van een 400m-baan (instelbaar). */
export function kmh(lapSec: number | null | undefined, lapMeters = 400): number | null {
  if (!lapSec) return null;
  return (lapMeters / lapSec) * 3.6;
}

export function cn(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

/**
 * Startnummers kunnen een letter hebben ("B98" naast "98", bv. bij een NK met twee divisies).
 * Intern blijft het één geheel getal: letterwaarde × 10000 + nummer. `bib` maakt er weer tekst van.
 */
export function bibNr(v: unknown): number | null {
  const m = String(v ?? "").trim().match(/^([A-Za-z])?\s*0*(\d{1,4})$/);
  return m ? (m[1] ? (m[1].toUpperCase().charCodeAt(0) - 64) * 10000 : 0) + Number(m[2]) : null;
}
export const bib = (nr: number) => (nr >= 10000 ? String.fromCharCode(64 + Math.floor(nr / 10000)) + (nr % 10000) : String(nr));
