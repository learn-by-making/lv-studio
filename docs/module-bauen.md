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
| Katalogeintrag | `NEW_BLOCKS` in `packages/workflow/src/blocks.ts` |
| Familie, Rolle, Kürzel, Beta | `CLASSIFICATION` und `BLOCK_CODES` in `packages/workflow/src/families.ts`, `BETA` in `packages/workflow/src/beta.ts` |
| Runner: was der Baustein tut | `buildRunners()` in `packages/app-state/src/runners.ts` (oder `runners-module.ts`, `m3/`) |
| Tipp | `packages/tipps/src/texts-blocks.ts` |

Ein kleines Vorbild: der Baustein `uebernehmen-bewerten` („Übernehmen und bewerten“).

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

## 2. Katalog, Familie, Beta

Ein Eintrag in `NEW_BLOCKS` mit `id`, `name`, `description`, `maturity`, `available`, `icon`,
`phase`, `inputs` und `outputs` (Anschlussarten wie `rooms`, `positions`, `findings`). Eine Datei,
die der Baustein hält, steht unter `files`, nicht unter den Anschlüssen. Ohne fertigen Code:
`available: false`. Ob zwei Bausteine sich verbinden lassen, entscheidet `connectionProblem()`.

Dann Familie und Rolle in `CLASSIFICATION`, ein Kürzel aus drei Zeichen in `BLOCK_CODES` und ein
Eintrag in `BETA`. Die Tests in `packages/workflow` nennen jeden Baustein, der in einer dieser
Tabellen fehlt.

## 3. Der Runner

```ts
// in buildRunners(context), packages/app-state/src/runners.ts
'door-signs': ({ inputs }) => {
  const rooms = valuesOf<Room[]>(inputs, 'rooms').flat();
  if (rooms.length === 0) throw new Error('Keine Räume angekommen.');
  return { positions: [doorSigns(rooms)] };
},
```

Das Paket in `packages/app-state/package.json` eintragen. Werfen ist erlaubt: `runWorkflow()`
meldet den Baustein mit dem Grund und lässt den Rest laufen. Der Test „every available catalogue
block has a runner“ (`packages/app-state/src/runners-blocks.test.ts`) prüft die Registrierung.

## 4. Der Tipp

In `packages/tipps/src/texts-blocks.ts` ein Eintrag mit `short` und `long`, deutsch und
unpersönlich: was der Baustein tut und was er nie tut. Der Anker ist `block:<id>`
(`anchorFor.block()`); der Abdeckungstest nennt jeden fehlenden Tipp.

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
- [ ] Katalog, `CLASSIFICATION`, `BLOCK_CODES`, `BETA`, Runner und Tipp eingetragen
- [ ] Grundregeln aus [invariants.md](invariants.md) eingehalten
- [ ] alle Commits mit `git commit -s`
