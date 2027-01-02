import { useEffect, useState } from "react";
import { Button, Card, CardTitle } from "./ui";
import type { TvSync } from "@/lib/hooks";

/** Dashboard gelijk laten lopen met tv of stream: die lopen altijd achter op de live-data, dus wij vertragen. */
export function SyncPanel({ sync, total, onClose }: { sync: TvSync; total: number | null; onClose: () => void }) {
  const [tap, setTap] = useState<number | null>(null);
  const shift = sync.raceNow() - Date.now() / 1000; // racetijd min kloktijd
  const options = tap == null ? [] : sync.leaderPasses.filter((p) => p.time <= tap + shift + 3 && p.time > tap + shift - 200).reverse().slice(0, 9);
  const set = sync.setDelay;
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const behind = Math.round(sync.behind());
  const late = behind > 50 && behind < 1800;
  return (
    <Card className="border-accent/50">
      <CardTitle right={<Button onClick={onClose}>Sluiten</Button>}>Gelijk met tv</CardTitle>
      {(late || sync.pending) && (
        <p className="mb-3 rounded-lg bg-surface-2 p-3 text-sm">
          {sync.pending ? "Gesynct op een ronde die nog moet binnenkomen. Zodra die er is, wordt het precies goed gezet."
            : `De bron loopt nu zelf ${behind} s achter. Je kunt gewoon tikken; kies de ronde die je op tv ziet, ook als er “verwacht” bij staat.`}
        </p>
      )}
      {tap == null ? (
        <div className="grid gap-3">
          <p className="text-sm text-ink-2">Kijk naar je tv of stream en tik precies als de eerste rijder over de finish komt.</p>
          <Button variant="solid" className="h-14 text-base" onClick={() => setTap(Date.now() / 1000)}>Nu over de finish</Button>
        </div>
      ) : options.length ? (
        <div className="grid gap-3">
          <p className="text-sm text-ink-2">Hoeveel ronden waren dat op tv? Sommige uitzendingen tellen één ronde anders; klopt het straks een hele ronde niet, kies dan de ronde ernaast.</p>
          <div className="grid grid-cols-3 gap-2 @2xl:grid-cols-6">
            {options.map((p) => (
              <button key={p.lap} onClick={() => { sync.match(tap, p.lap); setTap(null); }}
                className="grid rounded-lg border border-line bg-surface-2 px-2 py-2 text-center hover:border-accent">
                <span className="text-lg font-semibold tabular">{p.lap} gereden</span>
                <span className="text-xs text-ink-2">{total ? `nog ${Math.max(0, total - p.lap)}, ` : ""}{Math.max(0, Math.round(tap + shift - p.time))} s achter{p.expected ? ", verwacht" : ""}</span>
              </button>
            ))}
          </div>
          <Button onClick={() => setTap(null)}>Opnieuw tikken</Button>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-ink-2">Van de laatste paar ronden is nog geen passage binnen. Probeer het bij de volgende ronde.</p>
          <Button onClick={() => setTap(null)}>Opnieuw tikken</Button>
        </div>
      )}
      <div className="mt-4 grid gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => set(sync.delay - 5)} aria-label="5 seconden minder vertraging">−5</Button>
          <Button onClick={() => set(sync.delay - 1)} aria-label="1 seconde minder vertraging">−1</Button>
          <span className="min-w-16 text-center font-semibold tabular">{sync.delay ? `${sync.delay} s` : "uit"}</span>
          <Button onClick={() => set(sync.delay + 1)} aria-label="1 seconde meer vertraging">+1</Button>
          <Button onClick={() => set(sync.delay + 5)} aria-label="5 seconden meer vertraging">+5</Button>
          {sync.delay > 0 && <Button onClick={() => set(0)}>Uitzetten</Button>}
        </div>
        <p className="text-xs text-ink-2">Loopt het dashboard voor op tv? Dan plus. Loopt het achter? Dan min.</p>
      </div>
    </Card>
  );
}
