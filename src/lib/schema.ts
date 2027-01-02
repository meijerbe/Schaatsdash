import { z } from "zod";

/**
 * Genormaliseerd datamodel. Elke bron (live API, geplakte tekst, demo) levert
 * een `RaceSnapshot`; alle analyses werken alleen op dit model.
 */

export const StandingSchema = z.object({
  pos: z.number().int(),
  nr: z.number().int(),
  name: z.string(),
  laps: z.number().int(),
  /** Totale tijd in seconden */
  time: z.number().nullable(),
  /** Achterstand op de leider in seconden (null bij leider of bij ronde-achterstand) */
  gap: z.number().nullable(),
  /** Aantal ronden achterstand op de leider (0 = zelfde ronde) */
  lapsDown: z.number().int(),
  /** Gat naar de rijder ervoor; de bron vult dit alleen bij een groepsbreuk */
  diffAhead: z.number().nullable(),
  /** Laatste rondetijd in seconden */
  lastLap: z.number().nullable(),
  /** Snelste eigen ronde (s) — alleen via live-koppeling */
  best: z.number().nullable().optional(),
  /** Sprintpunten — alleen via live-koppeling */
  points: z.number().nullable().optional(),
  finished: z.boolean().optional(),
  /** Officiële uitlopergroep (1–3) zoals de jury die zet; 0/undefined = geen */
  breakaway: z.number().int().optional(),
});

export const RiderSchema = z.object({
  nr: z.number().int(),
  name: z.string(),
  sponsor: z.string().nullable(),
});

export const RaceInfoSchema = z.object({
  track: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  lapsTotal: z.number().int().nullable(),
  lapsToGo: z.number().int().nullable(),
  /** Wedstrijdduur in seconden */
  duration: z.number().nullable(),
  /** Rondelengte in meters (natuurijs kan veel langer zijn dan 400) */
  lapLength: z.number().nullable().optional(),
  /** Geplande start (ISO) */
  startsAt: z.string().nullable().optional(),
});

export const RaceStatsSchema = z.object({
  avgLap: z.number().nullable(),
  fastestLap: z
    .object({ time: z.number(), nr: z.number().int(), lap: z.number().int().nullable() })
    .nullable(),
  started: z.number().int().nullable(),
  active: z.number().int().nullable(),
});

export const RaceSnapshotSchema = z.object({
  /** ISO-tijdstip van ophalen */
  capturedAt: z.string(),
  source: z.enum(["live", "paste", "demo"]),
  race: RaceInfoSchema,
  standings: z.array(StandingSchema),
  riders: z.array(RiderSchema),
  stats: RaceStatsSchema,
});

export type Standing = z.infer<typeof StandingSchema>;
export type Rider = z.infer<typeof RiderSchema>;
export type RaceInfo = z.infer<typeof RaceInfoSchema>;
export type RaceStats = z.infer<typeof RaceStatsSchema>;
export type RaceSnapshot = z.infer<typeof RaceSnapshotSchema>;

/**
 * De baan krijgt eerst de naam van de volgende wedstrijd en pas later een lege stand. Een stand waarin langer
 * is gereden dan er sinds de start verstreken is, hoort dus nog bij de vorige wedstrijd (20 min speling).
 */
export function isPreviousRace(s: RaceSnapshot, startsAt = s.race.startsAt): boolean {
  if (!startsAt) return false;
  const elapsed = (Date.parse(s.capturedAt) - Date.parse(startsAt)) / 1000;
  return s.standings.some((r) => r.time != null && r.time > elapsed + 1200);
}

/** Sleutel van een wedstrijd: baan + titel + subtitel (categorie/datum). */
export function raceKey(r: RaceInfo): string {
  return [r.track, r.title, r.subtitle ?? ""].join(" | ");
}
