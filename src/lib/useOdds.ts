import { useContext, useEffect, useMemo, useState } from "react";
import type { Stage } from "./allround";
import type { PrBest } from "./isu";
import { buildOddsInput, checkpoints, odds, type Checkpoint, type Odds, type OddsInput } from "./odds";
import { RinkAltitude } from "./prpace";

export interface Moment { at: Checkpoint; o: Map<number, Odds> }
export interface OddsState { x: OddsInput | null; list: Moment[]; done: boolean }

/** Rekent alle momenten uit in kleine stappen, zodat de pagina blijft reageren. Het nieuwste moment eerst. */
function useMoments(x: OddsInput | null) {
  // Alleen opnieuw rekenen als er een uitslag, startlijst of PR bij komt; niet bij elke doorkomst
  const key = x ? JSON.stringify(x.riders.map((r) => [r.nr, r.base, r.xvar, r.time, r.pair, r.out])) : "";
  const [state, setState] = useState<{ key: string; list: Moment[]; done: boolean }>({ key: "", list: [], done: false });
  useEffect(() => {
    if (!x || !x.riders.length) return;
    const all = checkpoints(x), out: Moment[] = [];
    let t: ReturnType<typeof setTimeout>;
    const step = () => {
      const end = performance.now() + 40;
      while (all.length && performance.now() < end) { const at = all.pop()!; out.unshift({ at, o: odds(x, at) }); }
      // Tussendoor de oude grafiek laten staan
      if (!all.length || out.length <= 3) setState((s) => (all.length && s.done ? s : { key, list: [...out], done: !all.length }));
      if (all.length) t = setTimeout(step);
    };
    t = setTimeout(step);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Winst- en podiumkansen op alle momenten van een toernooi */
export function useOdds(stages: Stage[], pbs: Map<number, Map<number, number>>, bests: Map<number, Map<string, PrBest>>, ready: boolean): OddsState {
  const altitude = useContext(RinkAltitude);
  const x = useMemo(() => (ready ? buildOddsInput(stages, pbs, bests, altitude) : null), [ready, stages, pbs, bests, altitude]);
  const { list, done } = useMoments(x);
  return { x, list, done };
}
