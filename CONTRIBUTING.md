# Mitmachen bei LV-Studio

Schön, dass du hier bist. Dieses Dokument erklärt, wie du LV-Studio lokal startest, wo was liegt,
welche Grundregeln gelten und wie ein Beitrag in das Projekt kommt. Fragen sind ausdrücklich
willkommen — als Issue. Antworten in der Regel innerhalb einer Woche.

(English summary at the end.)

## Einrichten

Voraussetzung: **Node.js ≥ 22.18** und npm. Es gibt keine Datenbank und keinen Server.

```sh
git clone https://github.com/learn-by-making/lv-studio.git   # oder deinen Fork
cd lv-studio
npm install
npm run dev:studio                                   # die App im Entwicklungsserver
npm test                                             # alle Tests (vitest)
npm run typecheck                                    # tsc --build über alle Pakete
npx tsc -p apps/studio                               # eine App prüfen (auch apps/frame)
npx biome lint .                                     # Lint
npm run abhaengigkeiten                              # Abhängigkeiten der Workspaces passen zu den Importen
npm run build:single --workspace @lv-studio/studio   # lv-studio.html
```

Die Datei landet in `apps/studio/dist-single/`. Der Build bricht ab, wenn eine externe
Adresse in der Datei steht.

## Wo was liegt

| Ort | Inhalt |
|---|---|
| `apps/studio` (`@lv-studio/studio`) | die App: zeigt die Oberfläche, Single-File-Build |
| `apps/frame` (`@lv-studio/layout-frame`) | die Oberfläche; exportiert `src/layout.tsx` |
| `packages/app-state` | Zustand und Aktionen der App (zustand); hier werden Bausteine an ihren Code gebunden (`src/runners.ts`) |
| `packages/workflow` | Baustein-Katalog, Verbindungsregel `connectionProblem()`, `runWorkflow()` |
| `packages/lv-model`, `packages/core` | Datenmodell, Projektformat, Zusammenführen von Vorschlägen, Sperren, Konflikte, Protokoll |
| `packages/module-api` | der Modulvertrag: `PositionProposal`, `ProposalResult`, `ConfirmableValue` |
| `packages/*` sonst | Fachpakete, alle rein (kein React, kein DOM) und getestet: gaeb, import, pdf, check, kosten, termine, … |
| `modules/*` | Fachmodule: flaechen, bim, bim-pruefung, bim-ansicht |
| `beispiele/` | erfundene Beispieldateien |
| `docs/` | Anleitungen, offene Fachfragen, [Entscheidungen](docs/ENTSCHEIDUNGEN.md) |

## Wege, beizutragen

1. **Bausteine mit Code.** Ein Fachpaket (reiner TypeScript-Code mit Tests) plus ein Baustein im Katalog, der
   es aufruft. Schritt für Schritt: [docs/module-bauen.md](docs/module-bauen.md).
2. **Layouts und Oberfläche.** Verbesserungen an `apps/frame`, `apps/gemeinsam` oder `apps/studio`:
   Bedienung, Barrierefreiheit, Texte. Was ein Layout an Logik braucht, gehört in ein Paket, nicht
   in eine Komponente.

**Eigene Bausteine ohne Code** kommen in einer späteren Version.

Daneben immer willkommen: Fehlerberichte mit Beispieldatei, Fachfragen (GAEB, VOB, DIN) und
Korrekturen in der Dokumentation.

## Die Grundregeln auf einer Seite

Die ausführliche Fassung mit Begründungen steht in [docs/invariants.md](docs/invariants.md)
(englisch). Kurz:

- **Kein Netz zur Laufzeit.** Keine CDN, keine Webfonts, keine Statistik, keine Telemetrie. Schriften
  kommen über `@fontsource`.
- **Pakete sind rein.** Alles außerhalb von `apps/` und `packages/app-state` hat kein React und kein
  DOM und hat Tests.
- **Module schreiben nie das LV.** Ein Modul liefert `PositionProposal[]`; `packages/core` führt
  zusammen und besitzt Sperren, Handwerte, Konflikte und Protokoll.
- **Fehlendes ist nie 0.** Ein Raum ohne Höhe wird mit Grund übersprungen; ein Preis ohne Angabe
  bleibt `null`; eine fehlende Menge heißt „fehlt".
- **Ein Wert sagt, woher er kommt** (`vorbelegt`, `atv` nur mit Fundstelle, `eigene` (früher `buero`, wird noch gelesen), `planer`, `ki`).
- **Regelwerte haben drei Zustände**: gesetzt + bestätigt, gesetzt + unbestätigt, `null` = nicht
  angewendet. Keiner ist durch einen anderen ersetzbar.
- **Eine Prüfung meldet, sie ändert nie** etwas. Ein Befund trägt seine Zahlen.
- **Geometrie wird gelesen, nie angenähert.** Was nicht exakt lesbar ist, bleibt mit Grund draußen.
- **Ein Produktname erreicht eine Position nur, wenn jemand ihn angehakt hat.**
- **Kein Normtext, kein GAEB aus dem Gedächtnis.** Regelsätze tragen Zahlen und Fundstellen (mit
  Ausgabe), nie den Wortlaut. GAEB-Strukturen nur gegen das offizielle Schema oder einen echten
  AVA-Import. Unsicher? → ein Issue „Fachfrage" statt einer Vermutung im Code.
- **Neue Abhängigkeit?** Nur mit einer Lizenz, die mit AGPL-3.0-or-later verträglich ist (MIT,
  BSD, ISC, Apache-2.0 und ähnliche); danach
  `node scripts/lizenzen.mjs` ausführen (schreibt `THIRD-PARTY-LICENSES.md`, die CI prüft das).
- **Nur erfundene Daten** in Tests, Beispielen und Screenshots. Keine echten Projekte, Namen oder
  Adressen.
- **Projektformat geändert?** `SCHEMA_VERSION` in `packages/lv-model/src/schema.ts` erhöhen, eine
  Migration und einen Test in `packages/core/src/project.ts` dazu.
- **Status nie nur über Farbe** — immer auch Wort, Gewicht, Linie oder Symbol.
- **Oberfläche deutsch, Code englisch.** Deutsch ist nur, was man in der App liest: Texte je App in
  `strings.ts`, Zahlen im deutschen Format. Namen im Code (Funktionen, Typen, Variablen) und
  Kommentare sind englisch.

## Ablauf: Branch, Pull Request, Prüfung

1. Repository forken (oder als Mitglied einen Branch anlegen). `main` ist geschützt; niemand pusht
   direkt darauf.
2. Einen Branch mit sprechendem Namen anlegen, z. B. `modul/fugenmengen` oder `fehler/tuerliste-mm`.
3. Kleine, in sich geschlossene Commits — jeder mit Sign-off (siehe DCO unten).
4. Pull Request gegen `main` öffnen und die Vorlage ausfüllen.
5. Die **CI muss grün sein**: Typecheck, Tests, Lint und der Build der App-Datei.
6. Die Maintainerin prüft. Für einige Bereiche ist die Prüfung durch sie Pflicht (`.github/CODEOWNERS`):
   GAEB (`packages/gaeb`), das
   Projektformat (`packages/lv-model/src/schema.ts`, `packages/core/src/project.ts`), die Grundregeln
   (`docs/invariants.md`) und `.github/`.

## DCO — Developer Certificate of Origin

LV-Studio verlangt **keine** Lizenzvereinbarung (CLA). Stattdessen bestätigst du mit jedem Commit
das [Developer Certificate of Origin 1.1](https://developercertificate.org): dass du den Beitrag
selbst geschrieben hast oder ihn unter einer passenden offenen Lizenz weitergeben darf, und dass
er unter der Lizenz des Projekts (**AGPL-3.0-or-later**, mit den zusätzlichen Bedingungen nach
§ 7 in `NOTICE`) veröffentlicht wird.

Das geschieht mit einer Zeile am Ende der Commit-Nachricht:

```
Signed-off-by: Vorname Nachname <adresse@example.org>
```

Git schreibt sie selbst, wenn du `-s` angibst:

```sh
git commit -s -m "Türliste: Breite in mm erkennen"
```

Vergessen? `git commit --amend -s` für den letzten Commit, `git rebase --signoff main` für alle
Commits des Branches. Eine GitHub-noreply-Adresse ist in Ordnung. Die CI prüft jeden Commit eines
Pull Requests auf die Zeile.

## Frei und offen

LV-Studio steht ganz unter **AGPL-3.0-or-later**; es gibt eine Fassung, und alles ist darin (siehe
README, „Frei und offen“). Jeder Beitrag landet dort. Der Hinweis „Beruht auf LV-Studio von
learnbymaking (learnbymaking.com)“ in der Info-Ansicht (`apps/gemeinsam/src/controls/about.tsx`) ist eine
zusätzliche Bedingung nach § 7 AGPL und bleibt stehen.

**Genannt werden:** Wer einen Beitrag leistet, wird in den Release-Notes und auf learnbymaking.com
genannt. Als Beitrag zählt alles, was übernommen wird: Code, Bausteine, Vorlagen, Dokumentation,
eine belegte Fachantwort, eine Beispieldatei oder ein nachvollziehbarer Fehlerbericht, der zu einer
Korrektur führt. Genannt wird der Name aus der `Signed-off-by:`-Zeile oder der GitHub-Name, wie du
es im Pull Request wünschst; wer nicht genannt werden möchte, schreibt das dazu.

## Mit Claude Code arbeiten

Leg dir eine eigene `CLAUDE.md` an und binde die Grundregeln mit `@docs/invariants.md` ein.
Persönliche Regeln gehören in `CLAUDE.local.md`, die von Git ignoriert wird.

## Verhalten

Freundlich, sachlich, geduldig. Fachfragen sind keine dummen Fragen. Wer andere herabsetzt, wird
ausgeschlossen.

---

## English

**Setup:** Node.js ≥ 22.18, `npm install`, `npm run dev:studio`, `npm test`, `npm run typecheck`,
`npx biome lint .`, `npm run abhaengigkeiten`, `npm run build:single --workspace @lv-studio/studio`.

**Ways to contribute:** modules (a pure package plus a catalogue block, see `docs/module-bauen.md`)
and layout/UI work; own blocks without code come in a later version.

**Ground rules** (details in `docs/invariants.md`): no runtime network requests; packages are pure; modules
never write the LV, they return `PositionProposal[]`; missing input is never zero; every value
states its source; rule values have three states; a check reports and never changes; geometry is
read, never approximated; a product name reaches a position only when ticked; no standard wording
and no GAEB structure from memory — open a "Fachfrage" issue instead; fictional data only; a
project format change bumps the schema version with a migration and a test; status is never shown
by colour alone; the UI is German, code and comments are English.

**Flow:** `main` is protected. Open a pull request, CI must be green, the maintainer reviews;
some areas need the maintainer's review (`.github/CODEOWNERS`).

**DCO:** no CLA. Sign off every commit (`git commit -s`) to certify the
[Developer Certificate of Origin 1.1](https://developercertificate.org); contributions are published
under the project's licence, AGPL-3.0-or-later (with the additional terms under section 7 in
`NOTICE`). CI checks every commit of a pull request for the `Signed-off-by:` line.

**Free and open:** everything is AGPL-3.0-or-later, one version with everything in it. Every merged
contribution (code, blocks, templates, docs, a sourced expert answer, a sample file, a bug report
that leads to a fix) is credited in the release notes and on learnbymaking.com. New dependencies
need a licence compatible with AGPL-3.0 (MIT, BSD, ISC, Apache-2.0 and the like).

**Claude Code:** keep your own `CLAUDE.md` and include the ground rules with `@docs/invariants.md`; personal rules go into `CLAUDE.local.md`, which is ignored.
