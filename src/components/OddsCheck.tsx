import { useState } from "react";
import { PARAMS, type OddsParams } from "@/lib/odds";
import { calibration, fit, loadCases, replay, score, type Row } from "@/lib/oddsCheck";
import { Button, Card, CardTitle } from "./ui";

/** Toernooien vanaf deze datum zijn niet gebruikt om de parameters te schatten */
const HOLDOUT = "2026-01-01";
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/** Controle van de winkans op afgeronde toernooien: komt een kans van 70% ook in 70% van de gevallen uit? */
export function OddsCheck() {
  const [msg, setMsg] = useState<string | null>(null);
  const [res, setRes] = useState<{ title: string; rows: Row[] }[] | null>(null);
  const [fitted, setFitted] = useState<OddsParams | null>(null);
  const run = async () => {
    try {
      const cases = await loadCases("2022-07-01", setMsg);
      const train = cases.filter((c) => c.start < HOLDOUT), test = cases.filter((c) => c.start >= HOLDOUT);
      setMsg("Parameters schatten…");
      setFitted(await fit(train, PARAMS));
      setMsg("Toernooien naspelen…");
      setRes([{ title: `Nieuwe toernooien (vanaf ${HOLDOUT.slice(0, 4)}), niet gebruikt bij het schatten`, rows: await replay(test, PARAMS) }, { title: "Toernooien waarop het model is geschat", rows: await replay(train, PARAMS) }]);
      setMsg(null);
    } catch (e) { setMsg(`Mislukt: ${(e as Error).message}`); }
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <h1 className="text-2xl font-bold">Klopt de winkans?</h1>
      <Card>
        <p className="mb-3 text-sm text-ink-2">Speelt alle afgeronde allround- en sprinttoernooien sinds 2022 na en vergelijkt de kans met de uitslag. Haalt een paar honderd uitslagen op; duurt een paar minuten en kan niet op wedstrijddagen.</p>
        <Button variant="solid" onClick={run} disabled={msg != null && !msg.startsWith("Mislukt")}>Controle starten</Button>
        {msg && <p className="mt-3 text-sm text-ink-2">{msg}</p>}
        {fitted && <p className="tabular mt-3 text-xs text-ink-2">In gebruik: {JSON.stringify(PARAMS)}<br />Nu geschat: {JSON.stringify(fitted, (_, v) => (typeof v === "number" ? +v.toFixed(4) : v))}</p>}
      </Card>
      {res?.map(({ title, rows }) => (
        <Card key={title}>
          <CardTitle>{title}</CardTitle>
          <p className="mb-3 text-sm text-ink-2">{new Set(rows.map((r) => r.c.id)).size} klassementen, {rows.length} momenten.</p>
          <div className="grid gap-6 lg:grid-cols-3">
            {(["win", "podium"] as const).map((w) => (
              <table key={w} className="tabular w-full text-sm">
                <caption className="pb-1 text-left font-semibold">{w === "win" ? "Winst" : "Podium"}</caption>
                <thead className="text-xs text-ink-2"><tr><th className="text-left">Kans</th><th className="text-right">Aantal</th><th className="text-right">Voorspeld</th><th className="text-right">Uitgekomen</th></tr></thead>
                <tbody>{calibration(rows, w).map((b) => <tr key={b.lo} className="border-t border-line"><td className="py-1">{pct(b.lo)}–{pct(b.hi)}</td><td className="text-right">{b.n}</td><td className="text-right">{b.n ? `${(b.said * 100).toFixed(1)}%` : "–"}</td><td className="text-right font-semibold">{b.n ? `${(b.was * 100).toFixed(1)}%` : "–"}</td></tr>)}</tbody>
              </table>
            ))}
            <table className="tabular w-full text-sm">
              <caption className="pb-1 text-left font-semibold">Favoriet wint</caption>
              <thead className="text-xs text-ink-2"><tr><th className="text-left">Moment</th><th className="text-right">Model</th><th className="text-right">Koploper</th><th className="text-right">Kans favoriet</th><th className="text-right">Log</th></tr></thead>
              <tbody>{score(rows).map((s) => <tr key={s.kind} className="border-t border-line"><td className="py-1">{s.kind === "vooraf" ? s.kind : `${s.kind}e afstand`}</td><td className="text-right font-semibold">{s.fav}/{s.n}</td><td className="text-right">{s.kind === "vooraf" ? "–" : `${s.leader}/${s.n}`}</td><td className="text-right">{pct(s.favP)}</td><td className="text-right">{s.log.toFixed(2)}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}
