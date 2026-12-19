import { useState } from "react";
import { X } from "lucide-react";
import { parseLivemarathonText } from "@/lib/parse-text";
import { RaceSnapshotSchema } from "@/lib/schema";
import { saveSnapshot } from "@/lib/db";
import { sourceUrl } from "@/lib/source";
import { Button } from "./ui";

/**
 * Handmatige invoer: plak de gekopieerde pagina (Stand en/of Rijders) of een JSON-export.
 * Werkt voor elke wedstrijd, ook zonder geconfigureerde live-bron.
 */
export function ImportDialog({ track, onClose, onDone }: { track: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setErr(null);
    try {
      const t = text.trim();
      if (t.startsWith("[") || t.startsWith("{")) {
        const arr = JSON.parse(t);
        for (const s of Array.isArray(arr) ? arr : [arr]) await saveSnapshot(RaceSnapshotSchema.parse(s));
      } else {
        await saveSnapshot(parseLivemarathonText(t, track));
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="imp-title">
      <div className="w-full max-w-xl rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="imp-title" className="text-lg font-semibold">Stand plakken · {track}</h2>
          <Button aria-label="Sluiten" onClick={onClose}><X className="size-4" /></Button>
        </div>
        <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-ink-2">
          <li>Open <a className="text-accent underline" href={sourceUrl(track)} target="_blank" rel="noreferrer">de livemarathon-pagina</a>.</li>
          <li>Selecteer alles (Ctrl/Cmd+A) op het tabblad <b>Stand</b>, kopieer en plak hieronder.</li>
          <li>Doe hetzelfde op <b>Rijders</b> voor de ploegen (eenmalig). Herhaal Stand voor extra rondes.</li>
        </ol>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={9}
          className="tabular w-full rounded-xl border border-line bg-surface-2 p-3 text-xs outline-none focus:border-accent"
          placeholder="Plak hier de pagina-tekst of een JSON-export…"
        />
        {err && <p className="mt-2 text-sm text-bad">{err}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Annuleren</Button>
          <Button variant="solid" onClick={submit} disabled={!text.trim()}>Toevoegen</Button>
        </div>
      </div>
    </div>
  );
}
