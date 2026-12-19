import { parseTime } from "./format";
import type { RaceSnapshot, Rider, Standing } from "./schema";

/**
 * Parser voor tekst die je kopieert van livemarathon.schaatsen.nl
 * (Ctrl/Cmd+A → kopiëren op het tabblad Stand en/of Rijders).
 * Werkt met tab-gescheiden tabelrijen (zo kopieert een browser een HTML-tabel)
 * en valt terug op spaties.
 */
export function parseLivemarathonText(text: string, track: string): RaceSnapshot {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, " ").trimEnd())
    .filter((l) => l.trim().length);

  const standings: Standing[] = [];
  const riders: Rider[] = [];

  let title = track;
  let subtitle: string | null = null;
  let lapsToGo: number | null = null;
  let lapsTotal: number | null = null;
  let duration: number | null = null;
  let avgLap: number | null = null;
  let fastest = null as { time: number; nr: number; lap: number | null } | null;
  let started: number | null = null;
  let active: number | null = null;
  let statBlock: "avg" | "fast" | null = null;

  for (const line of lines) {
    const t = line.trim();

    // Kop: "Breda - Marathon Cup 8" gevolgd door "— Topdivisie Mannen - … - 19-12-2026"
    if (/^[—–-]\s/.test(t) && !subtitle) {
      subtitle = t.replace(/^[—–-]\s*/, "");
      continue;
    }
    const lapsM = t.match(/Ronden te gaan\s*(\d+)\s*van\s*(\d+)\.?\s*(?:Duur:\s*([\d:.]+))?/i);
    if (lapsM) {
      lapsToGo = Number(lapsM[1]);
      lapsTotal = Number(lapsM[2]);
      duration = parseTime(lapsM[3]);
      continue;
    }
    if (/^Gemiddelde ronde/i.test(t)) { statBlock = "avg"; continue; }
    if (/^Snelste ronde/i.test(t)) { statBlock = "fast"; continue; }
    const tijdM = t.match(/^Tijd:\s*([\d:.,]+)/i);
    if (tijdM) {
      const v = parseTime(tijdM[1]);
      if (statBlock === "avg") avgLap = v;
      if (statBlock === "fast" && v != null) fastest = { time: v, nr: 0, lap: null };
      continue;
    }
    const rijderM = t.match(/^Rijder:\s*0*(\d+)/i);
    if (rijderM && fastest) { fastest.nr = Number(rijderM[1]); continue; }
    const rondeM = t.match(/^Ronde:\s*(\d+)/i);
    if (rondeM && fastest && statBlock === "fast") { fastest.lap = Number(rondeM[1]); continue; }
    const gestartM = t.match(/^Gestart:\s*(\d+)/i);
    if (gestartM) { started = Number(gestartM[1]); continue; }
    const actiefM = t.match(/^Actief:\s*(\d+)/i);
    if (actiefM) { active = Number(actiefM[1]); continue; }

    if (line.includes("\t")) {
      const c = line.split("\t").map((x) => x.trim());
      if (!/^\d+$/.test(c[0] ?? "") || !/^\d+$/.test(c[1] ?? "")) continue;
      // Rijders-tab: Pl, Nr, Naam, Sponsor, (checkbox)
      if (c.length <= 5 && !/^\d+$/.test(c[3] ?? "x")) {
        riders.push({ nr: Number(c[1]), name: c[2], sponsor: c[3] || null });
        continue;
      }
      // Stand-tab: Pl, Nr, Naam, Rnd, Tijd, Achter, Verschil, Ronde
      standings.push(toStanding(c[0], c[1], c[2], c[3], c[4], c[5] ?? "", c[6] ?? "", c[7] ?? ""));
      continue;
    }

    const m = t.match(/^(\d+)\s+(\d+)\s+(.+?)\s+(\d+)\s+(\d+:[\d:.]+|\d+\.\d+)\s*(.*)$/);
    if (m) {
      const rest = m[6].trim().split(/\s+/).filter(Boolean);
      let achter = "", verschil = "", ronde = "";
      if (rest.length) ronde = rest.pop()!;
      const rndIdx = rest.indexOf("rnd");
      if (rndIdx > 0) {
        achter = `${rest[rndIdx - 1]} rnd`;
      } else {
        achter = rest[0] ?? "";
        verschil = rest[1] ?? "";
      }
      standings.push(toStanding(m[1], m[2], m[3], m[4], m[5], achter, verschil, ronde));
      continue;
    }

    // Eerste niet-herkende regel met " - " vóór de subtitel is de titel
    if (!subtitle && / - /.test(t) && t.length < 80 && !/schaatsen\.nl/i.test(t)) title = t;
  }

  if (!standings.length && !riders.length) {
    throw new Error("Geen stand of rijders herkend. Kopieer de hele pagina (Ctrl/Cmd+A) op het tabblad Stand.");
  }

  return {
    capturedAt: new Date().toISOString(),
    source: "paste",
    race: { track, title, subtitle, lapsTotal, lapsToGo, duration },
    standings,
    riders,
    stats: { avgLap, fastestLap: fastest, started, active },
  };
}

function toStanding(
  pos: string, nr: string, name: string, laps: string, time: string,
  achter: string, verschil: string, ronde: string,
): Standing {
  const rnd = achter.match(/(\d+)\s*rnd/i);
  return {
    pos: Number(pos),
    nr: Number(nr),
    name: name.trim(),
    laps: Number(laps),
    time: parseTime(time),
    gap: rnd ? null : parseTime(achter),
    lapsDown: rnd ? Number(rnd[1]) : 0,
    diffAhead: parseTime(verschil),
    lastLap: parseTime(ronde),
  };
}
