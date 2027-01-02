# Schaatsdash

Live: https://schaatsdash.vercel.app — `#/kalender`, `#/Breda` (marathonbaan), `#/isu/<evenement>[/<onderdeel>]`.

Live analyse-dashboard voor marathonschaatsen (bron: livemarathon.schaatsen.nl), gemaakt als
second screen naast de tv. Werkt per baan (`#/Breda`, `#/Den%20Haag`, …), dus voor elke wedstrijd.

**Stack:** Vite 8 · React 19 · TypeScript · Tailwind CSS 4 · Recharts 3 · TanStack Table 8 · zod 4 ·
Dexie 4 (IndexedDB) · lucide-react · eigen DDP-client (Meteor-protocol, geen extra dependency) · Vercel Functions.

## Weergaven

- **Live** – ronden te gaan, bovenaanzicht van de baan met geschatte posities ("Op het ijs"),
  koerssituatie (groepen op achterstand), groepen met rijders en officiële uitlopers (U1–U3),
  gevolgde rijders, sprintpunten, grootste positiewissels, wedstrijdcijfers.
- **Analyse** – achterstand per rijder, rondetijd per positie, tempo per ronde (snelste/mediaan),
  voorsprong eerste groep op peloton, achterstandsverloop van gevolgde rijders.
- **Stand** – sorteerbare/zoekbare tabel, sterren om te volgen, export naar CSV/JSON (alle vastgelegde standen).
- **Ploegen** – rijders per sponsor en hoeveel daarvan in de kopgroep.

Tv-functies: donkere modus standaard, scherm blijft aan (Wake Lock), volledig scherm, auto-verversen (3–30 s),
korte markering bij wijzigingen.

## Databronnen

livemarathon.schaatsen.nl is een Meteor-app; de data komt via **DDP** over
`wss://livemarathon.schaatsen.nl/websocket` (`src/lib/livemarathon.ts`).

| Publicatie | Parameters | Collectie | Inhoud |
|---|---|---|---|
| `tracks.public` | – | `tracks` | banen met actuele wedstrijd (naam, categorie, datum) |
| `races.inTrack` | `{ trackId }` | `races` | ronden (totaal/rondebord), racetijd, snelste/gem. ronde, aantal rijders |
| `stand.inTrack` | `{ trackId }` | `stand` | per rijder: `Shownummer`, `Naam`, `Sponsor`, `AantalRonden`, `TijdSort` (ms), `Lap`, `Fastest`, `Punten`, `Finished`, `Meter` |

1. **Live, rechtstreeks** – de browser abonneert zich via DDP; elke passage komt als push binnen.
2. **Live via server** – lukt de directe websocket niet binnen 10 s, dan pollt de app `/api/race?baan=…`
   (Vercel Function die kort via DDP verbindt). Optioneel `LIVEMARATHON_WS_URL` om de URL te overschrijven.
3. **Plakken** – tekst van de pagina (tab Stand/Rijders) of een JSON-export.
4. **Demo** – twee echte standen van Breda, Marathon Cup 8 (19-12-2026).

Opslag (IndexedDB): per rijder per ronde één passage, plus één stand per kopronde. Daarmee bouwt
het achterstandsverloop zich op zolang een scherm meekijkt. De positieverschillen (▲/▼) zijn ten
opzichte van de vorige kopronde.

**Achterstandscorrectie:** zodra de leider over de streep gaat telt de bron iedereen die nog niet
gepasseerd is als "1 rnd" achter. `correctGaps()` rekent de achterstand uit op de passage van de
leider in dezelfde ronde; alleen bij ≥ 0,9 rondetijd (of een gestopte rijder) blijft het een ronde.

**Op het ijs:** positie = (geschatte racetijd − laatste passage) / laatste rondetijd. Het is een prognose:
de bron geeft alleen finishpassages (behalve bij multilus-banen, veld `Meter`). Groepen worden afgeleid uit gaten ≥ 1 s (zoals de kolom "Verschil" op de site).

Testen zonder live wedstrijd: `VITE_LM_WS_URL=ws://localhost:8765 npm run dev` met een eigen mock-DDP-server.

## Opslag (Supabase)

Project `jchair-planner`, eigen schema `schaatsdash` (niet via de REST-API blootgesteld; RLS aan, geen policies).

| Onderdeel | Wat |
|---|---|
| `races`, `riders`, `passages`, `standings` | per wedstrijd: metadata, rijders (met KNSB-relatienummer), elke passage per rijder per ronde, ruwe stand per kopronde |
| Edge Function `sd-recorder` | DDP-opname; pg_cron-job `schaatsdash-recorder` roept hem elke minuut aan (header `x-recorder-token` uit `schaatsdash.config`). Alleen actief bij wedstrijden die starten tussen −45 min en +4 uur. `?track=<baan>` legt een baan handmatig vast. |
| Edge Function `sd-read` | publiek, alleen lezen: `?track=`, `?race=`, `?list=1` |

Het dashboard laadt bij openen de opname en vult die aan met live data; gemiste ronden worden elke minuut bijgeladen.
Broncode van de functies: `supabase/functions/`.

## ISU (wereldbeker, EK, WK, junioren)

Openbare API van de officiële ISU-resultatensite (`api.isuresults.eu`), via proxy `/api/isu?path=…`:

| Pad | Inhoud |
|---|---|
| `/events/` | kalender (nieuwste eerst) |
| `/events/{isuId}/competitions/` | programma per onderdeel, met `isLive` |
| `/events/{isuId}/competitions/{n}/results/` | uitslag met per ronde `passageTime` en `rank` |

- **Massastart** → zelfde dashboard als marathons (land = "ploeg"), live ververst elke 3 s bij `isLive`.
- **Afstanden** → uitslag, virtueel klassement per ronde (positie over alle ritten heen) en rondeschema.

## Kopwerk

`leadStats()`: per ronde de passages sorteren, groepen splitsen bij een gat ≥ 1 s; de eerste van elke groep telt
als kopwerk voor die ronde. Benadering: eerste over de finishlijn, niet wie de hele ronde op kop reed.

## Ontwikkelen en deployen

```bash
npm install
npm run dev          # http://localhost:5173  (zonder API → plakken/demo)
npm run build
npx vercel           # of koppel de repo in Vercel; framework: Vite
```

## Mogelijke vervolgstappen

- Server-side opnemen (Vercel Cron + Supabase) zodat historie ook bestaat als niemand meekijkt.
- Sprint- en eindsprintpunten, zodra de bron die levert.

## Seizoensoverzicht (`#/seizoen`)

Per rijder (sleutel: KNSB-relatienummer) over alle opgenomen livemarathon-wedstrijden van het seizoen (vanaf 1 juli),
filterbaar op categorie. Berekend in de database door `schaatsdash.season_stats(from, category)`, geserveerd via
`sd-read?season[=jaar]&cat=…`.

- Uitslag = eindstand (laatste opgeslagen stand per wedstrijd), gesorteerd zoals livemarathon.
- Uitlopers = U-markering van de jury (`Groep > 0`) in de eindstand.
- Kopwerk alleen uit wedstrijden met ≥ 80 % van de ronden als passage opgenomen.
- Livemarathon bewaart per baan alleen de laatste wedstrijd. Eenmalig vastleggen van alle banen:
  `sd-recorder?track=*` (met recorder-token).

## Toernooien: allround, sprint en NK's (`#/isu/<event>`, `#/knsb/<event>`)

De ISU (`api.isuresults.eu`) en de KNSB (`live-api.schaatsen.nl`, achter liveresults.schaatsen.nl) draaien op hetzelfde
platform met hetzelfde datamodel. Beide lopen via `api/isu.ts` (`src=isu|knsb`). Event-id's overlappen tussen de bronnen,
dus de bron staat altijd in de route. De API's zijn publiek leesbaar, maar er is geen gebruiksbelofte: houd het pollen
beperkt (alleen de lopende afstand elke 3 s, met cache op de proxy).

`src/lib/allround.ts` berekent het klassement zelf uit de afstandsuitslagen:

- Punten = tijd (honderdsten) per 500 m, afgekapt op drie decimalen.
- Tijdens een afstand staat alleen wie gereden heeft in het klassement. Het officiële klassement zet die rijders
  vóór iedereen die nog moet, wat halverwege een misleidend beeld geeft.
- "Nodig voor 1e" = (totaal leider - eigen punten tot nu toe) x afstand/500.
- Rit op het ijs: verschil met de klassementsleider op dezelfde doorkomst, gecorrigeerd voor de punten vooraf.
- Prognose = gereden punten + PR op de resterende afstanden.

## Wissel van wedstrijd op dezelfde baan (opname)

Livemarathon hernoemt een baan voordat de oude stand is gewist. De recorder schrijft pas weg als geen enkele rijder nog
dezelfde ronden en tijd heeft als in de vorige race. Eerdere vervuilde rijen worden niet verwijderd, maar weggefilterd door
de views `schaatsdash.valid_standings` en `schaatsdash.valid_passages`.

## Pupillen en junioren

Wedstrijden met pupillen/junioren in titel, categorie of competitie worden niet opgenomen en niet door `sd-read` geleverd
(kolom `races.youth`, zelfde patroon in de recorder). Jeugdrijders in een gemengde categorie zijn niet te herkennen.
Van een overgeslagen race bewaart de recorder alleen ronden + tijd (zonder naam), om de oude stand bij een wissel te herkennen.

De job `schaatsdash-cronlog-cleanup` ruimt wekelijks de cronlogs van de schaatsdash-jobs ouder dan 7 dagen op.

### Analyse-tab (`ChampionshipCharts.tsx`)

Vrije keuze van rijders (vanaf de negende komen kleuren terug, met streepjeslijn); verloop van het klassement (alleen volledig gereden afstanden), sprinter of stayer,
winst/verlies per afstand (t.o.v. snelste of eigen PR), verschil per doorkomst en rondetijden met verval.

### Live-grafieken bij de stand (`LiveCharts.tsx`)

- Verloop: verschil met de klassementsleider per doorkomst, inclusief achterstand of voorsprong vóór de start (`courses` in `allround.ts`).
- Nodig-lijn (streepjes): van de laatste doorkomst (of de start) recht naar het doel, de leiding of plek 3. Benodigde ronde = resterende tijd / resterende ronden.
- Iedereen op één as: gereden, op het ijs (tussenstand) en nog te rijden (als de rijder zijn PR rijdt).
- Lagen en doel worden per browser bewaard (`sd-live-lagen`, `sd-live-doel`). "Automatisch" volgt de rit op het ijs, de top 3 en gevolgde rijders.

### Rit tegen PR-schema (`api/pr.ts`, `src/lib/prpace.ts`, `PrPace.tsx`)

De bron geeft bij een PR wel tijd, datum en baan, maar geen ronden. `api/pr.ts` zoekt daarom het evenement (KNSB en ISU) op
baan en datum, en daarin de rijder op achternaam en eindtijd. Is de race er niet, dan wordt het PR verdeeld volgens het verloop
van de 7 rijders met de dichtstbijzijnde eindtijd. Getoetst op de 5000 m mannen van het NK 2027 (20 ritten, telkens de eigen rit
weggelaten): gemiddeld 1,4 s ernaast per doorkomst, tegen 2,2 s bij één gemiddeld tempo en 2,4 s bij opening + vlakke ronden.
"Koers op" = PR x (huidige doorkomst / schema op dat punt).

**Hoogte.** `usePaces` kan het PR omrekenen naar de hoogte van de huidige baan: factor 1 + 2,1 % x (hoogte PR - hoogte hier) / 1000 m,
het gemiddelde voor senioren uit "Race factors affecting performance times in elite long-track speed skating" (VU). Het blijft een
gemiddelde; het echte PR staat er altijd bij. **Raceopbouw** (`LapProfile.tsx`) zet rondetijden van vandaag naast de PR-race en naast
vergelijkbare rijders (de 7 dichtstbijzijnde PR/eindtijden, geschaald naar dezelfde eindtijd).

### Winkans (`src/lib/odds.ts`, `OddsCard.tsx`, controle op `#/winkans-check`)

- ln(tijd / PR omgerekend naar deze baan) = gemiddelde + effect van de afstand vandaag + vorm van de rijder + toeval, alles normaal verdeeld.
  Gereden tijden werken exact door in de verwachting voor de rest; daarna 4000 simulaties met vaste seed. 1% kans per rit op uitval.
- Parameters: maximale aannemelijkheid op 24 klassementen uit 2022-2025. Getoetst op 10 klassementen uit 2026 (controlepagina rekent dit na).
- Beperkingen: bij oude toernooien is de baan van een sindsdien verbeterd PR onbekend (tussenhoogte met extra marge). De selectie voor de
  slotafstand telt pas mee zodra de startlijst er is. Een rit die nog bezig is telt niet mee.
- De controlepagina doet honderden aanvragen en weigert daarom op dagen waarop de KNSB of ISU een wedstrijd heeft.

### Rit voor rit (`src/lib/facts.ts`, `PairCard.tsx`)

- Per rit: stand vooraf, benodigde tijd (gemeten aan wie toen klaar was), PR, vorm dit toernooi, winkans en onderlinge stand binnen het toernooi.
- Weetjes zijn vaste regels op de uitslagen, met een gewicht (`w`). "Tot nu toe" wordt "tot dan toe" zodra iemand het verbetert.
  Vergelijkingen pas bij minstens vier andere rijders. De lijst "Opvallend" toont alleen weetjes die nog gelden en `w >= 5`.
- "Vorm" = gemiddelde afwijking van het PR, omgerekend naar deze baan, op de al gereden afstanden.

### Indeling en vormgeving

- `Shell.tsx`: zijbalk vanaf 1024 px (ingeklapt tot 1280 px, keuze wordt bewaard), daaronder een tabbalk onderin. `Page` = kop, `WithRail` = vaste zijkolom vanaf 1280 px; smaller plaatst de pagina hem zelf (`inline`).
- `lib/agenda.ts`: één opvraging voor zijbalk en kalender.
- Kaarten zijn containers: gebruik `@lg:`/`@4xl:` in plaats van `lg:`, zodat de indeling klopt met en zonder zijbalk.
- Kleuren en letter (Archivo, smal gezet voor cijfers en koppen) staan in `index.css`. Oranje is alleen voor actief of gevolgd. Wit/rood bandje = binnen-/buitenbaan.
- Lange uitleg gaat in `Note` (dichtgeklapt).

### Startnummers en uitstappers

- Nummers met een letter (B98 naast 98) zijn intern `letter × 10000 + nummer`; `bib()` toont ze weer. De opname bewaart ze als 9000+; `server.ts` koppelt die op naam.
- `isOut` (derive.ts): minstens twee ronden achter en ruim twee ronden niet langsgekomen = "Uit koers". Gelosten en uitstappers staan niet op de baan of in de rondetijdgrafiek, tenzij gevolgd en nog in koers.

## Gelijk met tv en terugzakken

- **Gelijk met tv** (`SyncPanel`, `rewind` in `lib/hooks.ts`): tv en streams lopen achter. Tik als de kop op tv over de finish komt en kies de ronde; het dashboard bouwt de race dan op uit de passages tot dat moment. De vertraging staat in `localStorage` (`sd-tv-delay`).
- **Terugzakken** (`findGuests` in `lib/derive.ts`): wie twee passages op rij samen met een groep over de streep komt met minder ronden, staat bij die groep als "rijdt mee". Een losse trage ronde vooraf (> 1,25× en > 8 s boven zijn mediaan) maakt er "teruggezakt" van.
