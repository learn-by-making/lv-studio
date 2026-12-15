# LV-Studio

**Ein modularer Baukasten mit Werkzeugen für die ganze AVA: Ausschreibung, Vergabe und Abrechnung.
Offen, im Browser, ohne Installation, ohne Cloud.**

**Beta 0.2.1** · herunterladen: [Releases](https://github.com/learn-by-making/lv-studio/releases) ·
mehr: [lv-studio.de](https://lv-studio.de) · *English summary [below](#english).*

Die Werkzeuge sind Bausteine, die man zu Workflows verbindet. Zum Beispiel macht LV-Studio aus Raum-,
Tür- und Bauteillisten, Plänen und vorhandenen LVs ein Leistungsverzeichnis, dessen Mengen sich bis
zum einzelnen Raum zurückverfolgen lassen, und gibt es als GAEB, PDF und Excel aus. Diese Beta enthält
die Ausschreibung; Vergabe und Abrechnung sind in Vorbereitung. Die App ist **eine einzige HTML-Datei**: herunterladen, doppelklicken,
arbeiten. Nichts wird installiert, nichts wird hochgeladen, die App **sendet nichts**: kein Server,
keine Konten, keine Statistik. LV-Studio ist frei und offen (AGPL-3.0-or-later).

- **Projekt → Vergabeeinheit → Workflows.** Die LV-Erstellung einer Vergabeeinheit besteht aus Workflows (Planung
  auswerten, Positionen, Mengen, Texte, LV zusammenstellen, Preise, Ausgabe …). Jeder Workflow hat
  oben seinen Tab; der „Projekt-Browser“, „Dateien“ (die Ablage und der Projektordner) und „Offene
  Punkte“ stehen in der Leiste links. Fertige Workflows stehen im Plus bereit.
- **Baukasten.** Die Arbeitsschritte sind Bausteine mit Ein- und Ausgängen, die sich zu einem
  Ablauf verbinden. Bausteine gehören zu Familien nach dem, was sie ausgeben, und tragen deren
  Farbe. Jeder Baustein hat eine Art mit ihrem Zeichen: Übersetzer, Hauptbaustein, Ausgabe oder
  Ansicht; Eingang, Ausgang und Workflows sind Strukturbausteine. Jeder Knoten zeigt seinen Zustand (⊗ Fehler, ! zu prüfen, ↻ nicht aktuell) und hat seine
  Eigenschaften. Der Ablauf wird ausgeführt, nicht nur gezeichnet.
- **Fahrplan.** Das einfache Bild des Baukastens: die Bausteine des offenen Workflows als Linie mit
  Haltestellen, ihrer Art und ihrem Zustand in Worten; eine Ebene höher alle Workflows der
  Vergabeeinheit und wie sie zusammenhängen.
- **Nachvollziehbare Mengen.** Jede Menge nennt ihre Räume und eine Formel in Worten. Ein Raum ohne
  Höhe wird mit Grund übersprungen, ein Preis ohne Angabe bleibt leer, eine Null wird nie erfunden,
  und eine Prüfung meldet nur, sie ändert nichts.
- **Das LV.** Eine Gliederung in bis zu vier Ebenen, Texte an jeder Stelle, Stände, die nie
  verändert werden, und Teil-LVs mit ihren eigenen Änderungen von Hand; Texte mit Feldern aus den
  Projektangaben.
- **Laden rechnet nicht von selbst.** Nach dem Laden einer Datei steht „nicht aktuell“ an allem,
  was davon abhängt, bis man aktualisiert. Eigene Eingaben im LV bleiben bei jedem Neuberechnen
  erhalten; ändert sich ein Quellwert darunter, wird das als Konflikt gemeldet.
- **Ablage.** Dateien werden am Eingang (IN) eines Workflows geladen, liegen in der Ablage des
  Projekts und werden in der Projektdatei mitgespeichert. Die Datei bestimmt, was sie ist: eine
  Tabelle eine Liste, eine IFC-Datei ein Modell, eine GAEB-Datei ein LV, eine PDF ein Dokument.
- **Projektordner.** Geladene Dateien werden in den Projektordner kopiert und mit ihrem Stand
  verknüpft, Ausgaben landen im Ordner des Gewerks, mit einer `herkunft.json` daneben.

<!-- Bilder folgen mit den finalen Screenshots der Beta. -->

## Stand: Beta 0.2.1

Immer noch eine Beta. Fehler sind zu erwarten. Bitte beachten:

- **GAEB DA XML (X81, X82, X83)** wird gegen das offizielle XSD 3.3 geprüft und wurde mehrfach in
  eine AVA eingelesen. Auch der Rückweg ist geprüft: ein LV, das in der AVA war, kommt mit denselben
  Positionen zurück, zugeordnet über die OZ. Geprüft ist das mit einem AVA-Programm; vor dem Versand
  die Datei in der eigenen AVA öffnen und kontrollieren. Die Gliederung in bis zu vier Ebenen und die
  Texte zwischen Positionen (neu in 0.2.1) sind gegen das XSD 3.3 geprüft, aber noch in keinem
  AVA-Programm eingelesen. Offene Fragen:
  [`docs/open-questions-gaeb.md`](docs/open-questions-gaeb.md).
- Alle Regelwerte (Abzugsregeln, Prüfschwellen) sind **vorbelegte Platzhalter**, kein Normtext und
  keine Norm-Aussage. Sie sind vom Planer zu bestätigen.
- **In Vorbereitung** und in der Beta nicht angeboten: die BIM-Prüfung und der Modellvergleich, der
  Leistungsfächer, Vergabe und Abrechnung, die KI-Bausteine, die Palette und das Erstellen eigener
  Bausteine in der App; im AVA-Datenaustausch das Wiedererkennen von Positionen bei geänderter OZ;
  im Wandler das Schreiben von IFC, im PDF-Werkzeug das Schwärzen. Bausteine, die noch nicht dabei
  sind, stehen im Baukasten grau mit „in Vorbereitung“. Ein Projekt, das sie schon enthält, rechnet
  sie weiter.
- Hinter „Beispiel laden“ liegen die **Kita Lerchenbühl** und die **Realschule Am Kiebitzhang** (alle
  Daten erfunden); „Demo starten“ führt Schritt für Schritt durch beide.
- **Projektdateien aus Beta 0.1.0 und 0.2.0 lassen sich in 0.2.1 nicht öffnen** (neues Projektformat
  `lvstudio/9`); die App sagt das in einem Satz.
- Ungespeicherte Arbeit sichert die App in diesem Browser; nach einem Neuladen bietet die Startseite
  sie an. Die Sicherung ersetzt das Speichern nicht.
- Ein LV aus „LV aus PDF lesen“ mit einer Position ohne Menge geht mit leerer Einheit nach GAEB;
  dieser Fall ist nicht gegen das XSD geprüft.
- Der Projektordner braucht einen Browser mit Dateisystem-Zugriff (Chrome, Edge). In Firefox und
  Safari sagt die App das und bietet Herunterladen an.
- Die Oberfläche ist deutsch.

Was als Nächstes kommt: [ROADMAP.md](ROADMAP.md). Was sich geändert hat: [CHANGELOG.md](CHANGELOG.md).

## Starten

**Ohne Entwicklungsumgebung:** die Dateien aus den
[Releases](https://github.com/learn-by-making/lv-studio/releases) herunterladen und im Browser
öffnen (Doppelklick genügt, auch offline):

| Datei | was |
|---|---|
| `lv-studio.html` | LV-Studio, die ganze App, mit Wandler und PDF-Werkzeug darin |
| `lv-studio-texterkennung.html` | LV-Studio mit Texterkennung: dieselbe App, deren PDF-Werkzeug auch gescannte Seiten liest; größer |
| `wandler.html` | der Wandler: Dateien umwandeln (Excel, CSV, PDF, Word, GAEB, IFC, LV-Studio, Text), mehrere nebeneinander in Tabs, mit Vorschau von Quelle und Ziel und einem Bericht; Umwandlungen als Datei speichern |
| `pdf-werkzeug.html` | das PDF-Werkzeug: Pläne und Texte als PDF ansehen, markieren, messen (auch mit Höhe und Volumen) und kommentieren; Markierungen in die PDF schreiben, Seiten bearbeiten; Markierungen und Kommentare als eigene Datei speichern |
| `pdf-werkzeug-texterkennung.html` | PDF-Werkzeug mit Texterkennung: dasselbe Werkzeug, das auch gescannte Seiten liest; größer |

Die Dateien der beiden Werkzeuge hießen bis 0.2.0 `lv-studio-wandler.html` und `lv-studio-pdf.html`.
Alle laufen offline und senden nichts, auch die Texterkennung: Sie läuft im Browser, mit den
deutschen Sprachdaten in der Datei. Eine Online-Demo und die Windows-App sind in Vorbereitung.

**Aus dem Quellcode** (Node.js ≥ 22.18):

```sh
git clone https://github.com/learn-by-making/lv-studio.git
cd lv-studio
npm install
npm run dev:studio      # Entwicklungsserver für die App
npm test                # alle Tests (vitest)
npm run build:single --workspace @lv-studio/studio
```

Der letzte Befehl schreibt `apps/studio/dist-single/lv-studio.html`. Wandler und PDF-Werkzeug baut
`npm run build:single --workspace @lv-studio/wandler-werkzeug` bzw. `--workspace @lv-studio/pdf-werkzeug`;
`npm run build:single` ohne `--workspace` baut alle drei. Die beiden Dateien mit Texterkennung
(LV-Studio und PDF-Werkzeug) baut `npm run build:texterkennung`; sie entstehen nur auf Wunsch, weil
sie deutlich größer sind.
Jede Datei läuft aus `file://` und wird beim Bauen darauf geprüft, dass sie keine externe Adresse
enthält.

## Ordner

```
apps/studio        die App und ihr Single-File-Build (@lv-studio/studio)
apps/frame         die Oberfläche: Kopfleiste mit den Workflows, Leisten links und rechts, Fenster
                   Workflow, Fahrplan, Baukasten und Eigenschaften, das LV-Raster, die Skins
apps/gemeinsam     gemeinsame Teile der Oberfläche (Seiten, LV-Raster, Baukasten-Graph, …)
apps/wandler-werkzeug, apps/pdf-werkzeug   die beiden Helfer als eigene Dateien
packages/          die Engine, rein und getestet: lv-model, core, workflow, gaeb, import, pdf,
                   check, stapel, app-state, … (alle @lv-studio/<name>)
modules/           Fachmodule: flaechen, bim, bim-pruefung, bim-ansicht
beispiele/         erfundene Beispieldateien und Demoprojekte, auch als Testdaten
docs/              Anleitungen, offene Fachfragen, Entscheidungen
```

## Weiterlesen

- [CONTRIBUTING.md](CONTRIBUTING.md) — mitmachen: Einrichtung, Grundregeln, Pull Requests, DCO
- [docs/ENTSCHEIDUNGEN.md](docs/ENTSCHEIDUNGEN.md) — was entschieden wurde und warum, die Hauptentscheidungen zuerst
- [ROADMAP.md](ROADMAP.md) — was als Nächstes kommt
- [CHANGELOG.md](CHANGELOG.md) — was sich je Version geändert hat
- [docs/architecture.md](docs/architecture.md) — wie der Code aufgebaut ist (englisch)
- [docs/module-bauen.md](docs/module-bauen.md) — einen Baustein mit Code beitragen
- [docs/was-geprueft-ist.md](docs/was-geprueft-ist.md) — was an Mengen und GAEB geprüft ist
- [MITWIRKENDE.md](MITWIRKENDE.md) — wie man mitmacht und wo die Mitwirkenden genannt werden

### Danksagung

LV-Studio steht auf den Schultern freier Software. Danke an alle, die diese Projekte bauen und pflegen:

- **In der App** (gehen in `lv-studio.html` und die Werkzeuge ein): [React](https://react.dev),
  [zustand](https://github.com/pmndrs/zustand), [zod](https://zod.dev),
  [pdf.js](https://mozilla.github.io/pdf.js/) von Mozilla,
  [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) in der Fassung von Cantoo,
  [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser),
  [fflate](https://github.com/101arrowz/fflate) und die Schriften
  [Inter](https://rsms.me/inter/) von Rasmus Andersson und
  [IBM Plex Sans Condensed und IBM Plex Mono](https://github.com/IBM/plex) von IBM über
  [Fontsource](https://fontsource.org). Jedes Paket mit Version und Lizenz:
  [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
- **Für die Texterkennung** (nur in den beiden Dateien mit Texterkennung):
  [tesseract.js](https://github.com/naptha/tesseract.js) und tesseract.js-core von Project Naptha
  und Mitwirkenden, darin [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), und die
  deutschen Sprachdaten aus `tessdata_best` des Tesseract-Projekts; alle unter Apache-2.0.
- **Zum Bauen und Prüfen:** [TypeScript](https://www.typescriptlang.org), [Vite](https://vite.dev),
  [Vitest](https://vitest.dev), [Biome](https://biomejs.dev),
  [Testing Library](https://testing-library.com), [jsdom](https://github.com/jsdom/jsdom),
  [Playwright](https://playwright.dev), [ts-morph](https://ts-morph.com) und
  [Node.js](https://nodejs.org).
- **Für die Beispieldaten:** [openpyxl](https://openpyxl.readthedocs.io) und
  [IfcOpenShell](https://ifcopenshell.org).
- **Standards:** GAEB DA XML vom Gemeinsamen Ausschuss Elektronik im Bauwesen und IFC von
  buildingSMART. LV-Studio liefert deren Schemadateien nicht mit.

### Frei und offen

LV-Studio ist **freie Software** unter der GNU Affero General Public License, Version 3 oder
später (AGPL-3.0-or-later). Es gibt **eine Fassung** für alle, und nichts ist gesperrt. Was in der Beta
noch „in Vorbereitung“ ist, kommt für alle mit derselben Datei.

Die AGPL in einfachen Worten:

- Jede und jeder darf LV-Studio benutzen, auch beruflich, kopieren, weitergeben und verändern.
- Wer eine veränderte Fassung weitergibt **oder anderen über ein Netzwerk zur Nutzung anbietet**,
  muss deren Quellcode unter derselben Lizenz offenlegen.
- Copyright-Vermerk, Lizenzhinweis und der Hinweis „Beruht auf LV-Studio von learnbymaking
  (learnbymaking.com)“ bleiben in der Info-Ansicht stehen (zusätzliche Bedingung nach § 7 AGPL,
  siehe [NOTICE](NOTICE)).
- LV-Studio kommt ohne Gewährleistung.

**Unterstützen:** Über [Patreon](https://www.patreon.com/learnbymaking) lässt sich die Arbeit
freiwillig unterstützen. Das Geld bezahlt Handbücher, Bausteinpakete, Vorlagen und die laufende
Pflege — **nicht den Zugang**: die App ist für alle dieselbe.

**Mitwirken:** Beiträge sind willkommen — Code, Bausteine, Vorlagen, Dokumentation, eine belegte
Fachantwort, eine Beispieldatei oder ein nachvollziehbarer Fehlerbericht. Wer beiträgt, wird in den
Release-Notes und auf learnbymaking.com genannt; wie es geht, steht in
[CONTRIBUTING.md](CONTRIBUTING.md).

Fragen, Fehler, Ideen: als Issue. Antworten in der Regel innerhalb einer Woche.

### Entstehung

LV-Studio ist ein privates Freizeitprojekt – ohne Mittel eines Auftrags- oder Arbeitgebers entstanden.

## Lizenz

AGPL-3.0-or-later, siehe [LICENSE](LICENSE) (der unveränderte Text der GNU AGPL v3) und
[NOTICE](NOTICE) mit den **zusätzlichen Bedingungen nach § 7 AGPL-3.0**: Der Hinweis „Beruht auf
LV-Studio von learnbymaking (learnbymaking.com)“ bleibt in der Info-Ansicht jeder abgeleiteten
Fassung erhalten, und der Name „LV-Studio“ und das Zeichen von learnbymaking sind nicht
mitlizenziert. Das gilt für das ganze Repository: App, Wandler, PDF-Werkzeug und
alle Pakete. © 2026 die Mitwirkenden von learnbymaking.com. Normen und deren Wortlaut sind nicht
enthalten.
Die Pakete und Schriften, die in die App-Dateien eingehen, stehen mit Version und Lizenz in
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) (meist MIT, pdf.js und die Texterkennung unter
Apache-2.0, die Schriften unter SIL OFL 1.1 — alle mit der AGPL verträglich).

---

## English

**LV-Studio** is an open, modular kit of tools for the whole German AVA process: tendering, awarding
and billing (*Ausschreibung, Vergabe, Abrechnung*). This beta covers tendering. For example, it turns
room, door and component lists, plans and existing bills of quantities (*Leistungsverzeichnis*, LV) into
an LV whose every quantity names its rooms and a formula in words, and exports it as GAEB DA XML,
PDF and Excel. It is a single HTML file that runs in the browser: no install, no cloud, it sends
nothing. The work is composed from blocks (*Baukasten*) wired into workflows; loading a file never
silently recalculates, missing input never becomes 0, and a check never changes anything.

**Status: Beta 0.2.1**, still a beta: expect errors. Project files from Beta 0.1.0 and 0.2.0 cannot be
opened (project format `lvstudio/9`). GAEB X81/X82/X83 validates against the official
XSD 3.3 and has been imported into an AVA program several times; the way back (an LV that was in
the AVA comes back with the same positions, matched by OZ) is tested with one AVA program. The
outline of up to four levels and the texts between positions, new in 0.2.1, validate against XSD 3.3
but have not yet been imported into an AVA program. The BIM check and the model comparison, award and
billing, AVA data exchange, the AI blocks, the palette and creating own blocks in the app are *in
preparation* and not offered in this Beta, as are writing IFC in the Wandler and redaction in the PDF
tool. The UI is German only. An online demo and the Windows app are in preparation.

**Run:** download the files from the
[Releases](https://github.com/learn-by-making/lv-studio/releases) and open them, or `npm install`,
`npm run dev:studio`, `npm test`, `npm run build:single --workspace @lv-studio/studio`. Besides
`lv-studio.html`, two tools ship as their own files: `wandler.html` (converter with source and target
preview; formerly `lv-studio-wandler.html`) and `pdf-werkzeug.html` (PDF plans and texts: view, mark
up, measure, comment, edit pages; formerly `lv-studio-pdf.html`). `lv-studio-texterkennung.html` and
`pdf-werkzeug-texterkennung.html` add text recognition for scanned pages (tesseract.js, in the
browser, offline).

**Free and open:** LV-Studio is free software under the GNU Affero General Public License,
version 3 or later (AGPL-3.0-or-later). There is one version for everyone. Whoever conveys a
modified version, or offers it over a network, must publish its source under the same licence and
keep the notice „Beruht auf LV-Studio von learnbymaking (learnbymaking.com)“ in its info view
(additional terms under section 7, see [NOTICE](NOTICE)). Support on Patreon is voluntary and pays
for manuals, block packs, templates and upkeep, not for access. Contributors are named in the
release notes and on learnbymaking.com; see [CONTRIBUTING.md](CONTRIBUTING.md) (German first, with
an English section). What comes next: [ROADMAP.md](ROADMAP.md); why it is built this way:
[docs/ENTSCHEIDUNGEN.md](docs/ENTSCHEIDUNGEN.md) (both German). LV-Studio is a private spare-time
project, made without the resources of a client or employer.
