# Einen Baustein mit Code beitragen

In der Oberfläche heißt alles „Baustein“. Diese Anleitung beschreibt einen Baustein mit eigenem
Code, der per Pull Request in LV-Studio selbst kommt. Im Code heißt die Fachlogik eines solchen
Bausteins oft „Modul“ (`modules/`, `@lv-studio/module-api`); gemeint ist dasselbe. Bausteine ohne
Programmcode kommen in einer späteren Version.

Die Grundregeln stehen in [invariants.md](invariants.md) und gelten für jeden Baustein. Für die
Schritte hier reicht: Ein Baustein schreibt nie das LV, er liefert Vorschläge
(`PositionProposal[]` in einem `ProposalResult` aus `@lv-studio/module-api`), und `packages/core`
führt sie zusammen. Ein Baustein, der prüft, liefert nur `findings`.

## Die Teile

| Teil | Ort |
|---|---|
| Paket mit der Fachlogik, rein und getestet | `packages/<name>/` |
| Definition: was der Baustein ist (Katalogeintrag mit Tipp) | `packages/workflow/src/blocks/<id>.ts` |
| Verhalten: was die App mit ihm tut, sein Runner | `packages/app-state/src/blocks/<id>.ts` |
| Oberfläche: Seite, Stationen, Datei am Knoten | `apps/gemeinsam/src/blocks/<id>.ts` |

Ein kleines Vorbild: der Baustein `uebernehmen-bewerten` („Übernehmen“).

## 1. Das Paket

`packages/<name>/` mit `package.json` (Name `@lv-studio/<name>`, `"main": "./src/index.ts"`, kein
Build-Schritt), `tsconfig.json` mit `references` auf die Abhängigkeiten, Code und Tests in `src/`.
Das Paket in die Wurzel-`tsconfig.json` unter `references` eintragen; `npm install` verlinkt es.

```ts
export function doorSigns(rooms: readonly Room[]): ProposalResult {
  // je Raum mit Nummer ein Schild; jede Menge mit contributions (je Raum) und formula (in Worten),
  // Räume ohne Nummer mit Grund in skipped, unitPrice: null
}
```

Tests liegen neben dem Code (`src/*.test.ts`) und laufen mit `npm test`; Testdaten sind erfunden.

## 2. Einen eingebauten Baustein anlegen

Ein eingebauter Baustein hat drei Dateien, jede nach seiner id benannt, und jede wird in die
`index.ts` ihres Ordners eingetragen:

| Datei | Inhalt | Eintragen in |
|---|---|---|
| `packages/workflow/src/blocks/<id>.ts` | `defineBlock({ … })`, exportiert als `<id>Block` | das Tupel `CATALOGUE_BLOCKS` in `packages/workflow/src/blocks/index.ts` |
| `packages/app-state/src/blocks/<id>.ts` | `defineBehaviour('<id>', { … })`, exportiert als `<id>Behaviour` | `BEHAVIOURS` in `packages/app-state/src/blocks/index.ts` |
| `apps/gemeinsam/src/blocks/<id>.ts` | `defineSurface('<id>', { … })`, exportiert als `<id>Surface` | `SURFACES` in `apps/gemeinsam/src/blocks/index.ts` |

Im Exportnamen steht die id in camelCase (`uebernehmen-bewerten` → `uebernehmenBewertenBehaviour`).

**Definition** (rein, ohne React): `id`, `name`, `description`, `family`, `role`, `code`, `help`,
`status`, `phase`, `inputs` und `outputs` (Anschlussarten wie `list`, `positions`, `findings`; jede Tabelle ist eine Liste mit Listenart).
Dateien lädt nur IN: eine Datei kommt in die Ablage, die Datei bestimmt ihre Datenart
(`kindOfFile`: xlsx/CSV → Liste, IFC → Modell, GAEB → LV, PDF → Dokument, `bauablauf-plan/1` →
Termine, `lvstudio-positionen/1` → Positionen), und ein Stecker von IN reicht sie über ein Kabel
weiter. Ein Baustein, der eine Datei liest, nimmt sie an einem Dateianschluss unter `files` mit
`kind` entgegen (der Leser holt sie mit `fileOf`/`heldFilesOf`, das Kabel geht vor einer Datei, die
er noch selbst hält); ohne `kind` ist der Dateianschluss nur angezeigt. Ob zwei
Bausteine sich verbinden lassen, entscheidet `connectionProblem()`. Familie und Art (Regeln in
`packages/workflow/src/families.ts`, Begriffe in `GLOSSARY.md`) und das Kürzel (`code`, drei
Zeichen) verlangt der Compiler. Die Familie ist die dessen, was der Baustein ausgibt: eine der zehn
(PLN Pläne und Dokumente, BIM BIM-Modell, LIS Listen, POS Positionen, TXT Texte, LV
Leistungsverzeichnis, PRS Preise, TRM Termine, HIN Hinweise, BEF Befunde) oder `null` für einen
Strukturbaustein und einen KI-Baustein. Die Art (`role`) ist `uebersetzer` (auch jeder Baustein ohne
Eingang und jede Prüfung), `hauptbaustein` (nur das LV), `ausgabe`, `ansicht` oder `struktur`;
`families.test.ts` meldet ein Kürzel, das schon vergeben ist oder andere Zeichen als A–Z und 0–9
hat. Die Reihenfolge im Tupel ist die des Katalogs; aus dem Tupel leitet sich der Typ `BlockId` ab.

**Verhalten** (`BlockBehaviour` in `blocks/behaviour.ts`): `runner` (Abschnitt 3), `kind` (die
Workflow-Art für einen Baustein, den keine Vorlage enthält), `wireFrom`/`wireTo` (bevorzugte
Nachbarn beim automatischen Einsetzen), `slot` (welche Quelle des Projekts er liest), `step`,
`appliesRuleValues`, `takesOverarchingInputs`.

**Oberfläche** (`BlockSurface` in `blocks/surface.ts`, nur Daten, keine Wörter und keine Farben):
`page` (eine id aus `PAGES` in `pages.tsx`; der Compiler prüft sie nicht), `stations` (die erste,
die die offene Phase hat, gewinnt) und `fileLoad` („Datei laden“ am Knoten: die Datei geht an IN
der Ebene, in die Ablage und über einen eigenen Stecker in den Baustein, `inFileLoad`; nur ein
Baustein, der ihre Datenart nicht am Kabel nimmt, hält sie noch selbst).

Ein ausgelassenes Feld heißt: der allgemeine Weg. Ein Baustein ohne Besonderheiten bekommt
`defineBehaviour('<id>', {})` und `defineSurface('<id>', {})`; die beiden Dateien braucht er trotzdem.

### Was sich meldet, wenn ein Schritt fehlt

- **Nicht im Tupel:** `defineBehaviour('<id>', …)` und `defineSurface('<id>', …)` übersetzen nicht,
  weil die id keine `BlockId` ist; `packages/workflow/src/blocks/files.test.ts` nennt die Datei, die
  im Katalog fehlt.
- **Verhalten oder Oberfläche fehlt:** `BEHAVIOURS` und `SURFACES` sind über jede `BlockId` getippt;
  ein fehlender Eintrag oder ein Eintrag unter der id eines anderen Bausteins ist ein Compilerfehler.
- **Datei falsch benannt oder falsch exportiert:** die `blocks/files.test.ts` in
  `packages/app-state` und `apps/gemeinsam` (eine Datei je Baustein, ein Export, Name und id
  passen, keine Datei übrig).
- **Gepinnte Listen:** `packages/app-state/src/blocks/index.test.ts` nennt die Bausteine mit `kind`,
  `slot`, `step`, den beiden Schaltern und mit Runner, `apps/gemeinsam/src/blocks/index.test.ts` die
  mit `page`, `stations` und `fileLoad`. Ein neuer Eintrag kommt dort bewusst dazu.
- **Ein lauffähiger Baustein ohne Runner:** „every available catalogue block has a runner“ in
  `packages/app-state/src/runners-blocks.test.ts`.

### Stellen außerhalb der drei Dateien

- **Status.** `ready` läuft und wird angeboten; `preparation` („in Vorbereitung“) läuft, wird aber
  nicht für neue Instanzen angeboten; `planned` hat noch keinen Code, lässt sich planen und
  verbinden, läuft nie; `retired` läuft, wo ein Projekt ihn hat, wird nirgends angeboten und
  braucht `retiredReason`. Gelesen wird `status` nur über `isBuilt`, `inBeta`, `inPreparation`,
  `blockOffered` (`packages/workflow/src/block-status.ts`) und `retiredRefusal`.
- **Ein Baustein, der nicht läuft,** obwohl er nicht `planned` ist (ein Katalog im Büro, der
  Ausgang), steht in der Ausnahmeliste von „every available catalogue block has a runner“.
- **Ein Baustein, der Eingangsdateien hält,** braucht eine Zeile in `INPUT_FOLDERS`
  (`packages/ablage/src/input-filing.ts`, `{ block: '<id>', extensions? }`), sonst landet seine Datei
  in `01_Grundlagen/Sonstiges`. `input-filing.test.ts` verlangt für jede Zeile einen Fall,
  `packages/app-state/src/input-folders-blocks.test.ts` prüft, dass die id im Katalog steht.
- **Soll ein neues Projekt ihn enthalten,** gehört er in die Vorlage einer Workflow-Art
  (`template()` in `WORKFLOW_KINDS`, `packages/workflow/src/workflow-kinds.ts`; `inNewProject` sagt,
  welche Arten ein neues Projekt bekommt). Eine Vorlage, die gespeicherte Dateien schon haben, wächst
  über `revision` und `TEMPLATE_UPGRADES`. Ohne Vorlage legt `kind` im Verhalten die Workflow-Art fest.
- **Gehört er zu einem Modul,** das pro Projekt an- und abgeschaltet wird (0025), steht er in
  `MODULE_BLOCKS` (`packages/workflow/src/modules.ts`); dasselbe Modul ordnet auch seinen Tipp ein.

### Gespeicherte ids

In gespeicherten Daten ist `definition` ein beliebiger Text: ein eingebauter Baustein, ein eigener
Baustein (`eigen:<id>@<version>`) oder einer, den diese Version nicht kennt. Code, der eine solche id
in der Hand hat, fragt `shippedBlock(id)`, `behaviourOf(id)` und `surfaceOf(id)`; für einen eigenen
oder unbekannten Baustein geben sie `undefined`. Eine neue Angabe je Baustein gehört in eine der drei
Dateien, nicht in eine neue Tabelle nach Baustein-id.

## 3. Der Runner

```ts
// im Verhaltenseintrag, packages/app-state/src/blocks/door-signs.ts
runner: (context) => ({ inputs }) => {
  // Die Listen der Art Räume am Kabel, gelesen mit dem Leser der Raumliste (liste-read.ts).
  const rooms = listenAt(inputs, 'raeume').flatMap((l) => roomsFromListe(l).rooms);
  if (rooms.length === 0) throw new Error('Keine Räume angekommen.');
  return { positions: [doorSigns(rooms)] };
},
```

Das Paket in `packages/app-state/package.json` eintragen. Werfen ist erlaubt: `runWorkflow()`
meldet den Baustein mit dem Grund und lässt den Rest laufen. `buildRunners()` in `runners.ts`
sammelt die Runner aus den Verhaltenseinträgen ein.

## 4. Der Tipp

Am Katalogeintrag das Feld `help` mit `short` und `long`, deutsch und unpersönlich: was der
Baustein tut und was er nie tut; einer, der nicht laufen kann, sagt „Vorschau“ oder „geplant“ und
warum. Der Compiler verlangt es an jedem Eintrag. Die Oberfläche zeigt beim Baustein dessen
`description`.

## 5. Prüfen

```sh
npm run typecheck
npm test
npx biome lint .
npm run build:single --workspace @lv-studio/studio
```

Danach in `npm run dev:studio` den Baustein im Baukasten eines Beispielprojekts setzen.

## Checkliste

- [ ] Paket rein, mit Tests; nur erfundene Daten
- [ ] Definition, Verhalten und Oberfläche angelegt und in ihre `index.ts` eingetragen (Definition
      mit `family`, `role`, `code`, `status` und dem Tipp in `help`; Runner im Verhalten)
- [ ] Ablage, Ausnahmeliste, Vorlage und Modul bedacht, wo sie gelten
- [ ] Grundregeln aus [invariants.md](invariants.md) eingehalten
- [ ] alle Commits mit `git commit -s`
