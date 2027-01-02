/**
 * Beweging van de stippen op de baan. Posities zijn in ronden (0–1, finish = 0).
 *
 * Iedereen krijgt het tempo van het veld: de laatste ronde van één rijder voorspelt zijn volgende slecht
 * (binnen een peloton wisselt dat tussen 27 en 34 s) en liet stippen uiteenlopen en weer samenklonteren.
 * Afwijkingen van de echte passages worden over ongeveer tien seconden weggewerkt.
 */
const COAST = 0.5;
const SETTLE = 10;
const MIN = 0.7, MAX = 1.4;
/** Groter verschil (na een onderbreking) wordt in één keer overgenomen */
const SNAP = 0.35;

/** Geschat deel van de ronde sinds de laatste passage; wie te laat is loopt voorbij de finish steeds trager uit. */
export function expected(since: number, lap: number) {
  const x = Math.max(0, since / lap);
  return x <= 1 ? x : 1 + COAST * (1 - Math.exp(-(x - 1) / COAST));
}

export function advance(old: number, since: number, lap: number, dt: number): number {
  const target = expected(since, lap);
  const diff = ((((target - old) % 1) + 1.5) % 1) - 0.5; // kortste weg over de baan
  if (Math.abs(diff) > SNAP) return target % 1;
  const x = since / lap;
  const pace = x < 1 ? 1 : Math.exp(-(x - 1) / COAST);
  // Blijft de passage lang uit, dan mag hij wel tot stilstand komen
  const min = x < 1.3 ? MIN : Math.min(MIN, pace);
  return (old + (dt / lap) * Math.min(MAX, Math.max(min, pace + (diff * lap) / SETTLE))) % 1;
}

export function fieldPace(laps: (number | null)[], fallback: number) {
  const ok = laps.filter((l): l is number => l != null && l > 20 && l < 60).sort((a, b) => a - b);
  return ok.length ? ok[ok.length >> 1] : fallback;
}
