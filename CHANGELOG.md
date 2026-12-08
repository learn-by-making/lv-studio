# Änderungen

Alle nennenswerten Änderungen an LV-Studio. Neueste Version oben.

## Beta 0.2.0

Immer noch eine Beta. Fehler sind zu erwarten. Dieselben drei Dateien wie in 0.1.0
(`lv-studio.html`, `lv-studio-wandler.html`, `lv-studio-pdf.html`), jetzt in Version 0.2.0;
Wandler und PDF-Werkzeug sehen aus wie bisher.

### Neu

- **Eine Oberfläche mit Designsystem**: oben eine Karteikarte je Workflow, links und rechts eine
  Leiste (links Projekte, Projekt, Workflow, Dateien, Offene Punkte; rechts Eigenschaften,
  Gliederung, Einstellungen, Suche, Verlauf, Hinweise, Info), unten eine Statuszeile mit der
  Version. Wandler und PDF-Werkzeug öffnen sich auch in der App, aus der Leiste rechts.
- **Vier Skins** unter Einstellungen → Darstellung: Standard, System OS, System MS und Architekt;
  alle außer System MS mit dunkler Ansicht.
- **Der Katalog in zehn Familien**, benannt nach dem, was ihre Bausteine ausgeben: Pläne und
  Dokumente (PLN), BIM-Modell (BIM), Listen (LIS), Positionen (POS), Texte (TXT),
  Leistungsverzeichnis (LV), Preise (PRS), Termine (TRM), Hinweise (HIN), Befunde (BEF). Dazu fünf
  Arten: Übersetzer, Hauptbaustein, Ausgabe, Ansicht, Strukturbaustein.
- **Eine Datenart „Liste“ und ein Baustein „Liste“** für jede Tabelle: Räume, Türen, Bauteile,
  Produkte, Kosten oder anderes. Er ersetzt Raumliste, Türliste, Einbauten, „Excel → Tabelle“,
  Leitfabrikat-Liste und „Kostenberechnung lesen“.
- **„LV ausgeben“**: ein Baustein für alle Formate des LV. Die Formate werden angehakt (GAEB X81,
  X82, X83, PDF, Excel, CSV, Word, lvstudio-lv/1); je Format entsteht eine Datei.
- **„Herstellertexte neutralisieren“**: Herstellertexte und Neutralisieren in einem Baustein, gegen
  die Liste der Produkte.
- **„LV aus PDF lesen“**: ein gedrucktes LV aus einer PDF mit Text lesen. Was der Leser nicht
  zuordnen kann, steht mit Zeilennummer im Bericht; ein GP, der nicht Menge × EP ist, wird
  gemeldet, nie korrigiert; eine fehlende Menge bleibt leer. Ein Scan ergibt kein LV, mit Grund.
- **Laden am Eingang**: Dateien werden am Eingang (IN) eines Workflows geladen und liegen in der
  Ablage des Projekts; sie werden in der Projektdatei mitgespeichert. Die Datei bestimmt ihre
  Datenart. Das Fenster „Dateien“ zeigt die Ablage als eine Liste, darunter den Projektordner.
- **„Eingänge“** auf der Seite eines Workflows: seine Eingänge wählen, ohne den Baukasten zu öffnen.
- **Neues Beispiel Kita Lerchenbühl** hinter „Beispiel laden“ (alle Daten erfunden): Raumliste,
  Türliste und Grundriss am Eingang, über „Liste“, „Flächengewerke“ und „Listen → LV“ zum LV
  und „LV ausgeben“; das gedruckte LV liegt in der Ablage.
- „Über LV-Studio“ beginnt mit einem Satz, was LV-Studio ist, und nennt lv-studio.de.

### Geändert

- **Projektformat `lvstudio/7`.** Projektdateien aus 0.1.0 werden nicht geöffnet; die App sagt das
  in einem Satz.
- Nicht mehr im Katalog: Modell lesen, LV lesen, Termine lesen und Positionen aus Datei (ihre
  Dateien liest jetzt der Eingang) und der Baustein Wandler (der Wandler bleibt ein Werkzeug).
  Vorlagenbibliothek, Eigene Regeln und Bauteilvorgaben stehen auf der Seite „Eigene
  Einstellungen“.
- „Modell → Liste“ ersetzt „BIM/IFC-Raumdaten“, „IFC → Tabelle“ und „Informationsauswertung“; wie
  alle IFC-Bausteine ist er noch in Vorbereitung.
- Die Prüfung „Normverweis ohne Ausgabe“ entfällt.
- Das Beispiel Bürohaus Lindenhof liegt nicht mehr in `lv-studio.html`; seine Dateien bleiben in
  `beispiele/`.

### In Vorbereitung

Wie in 0.1.0 grau mit „in Vorbereitung“: IFC-Modelle und die BIM-Prüfung, Vergabe und Abrechnung,
der AVA-Datenaustausch, die KI-Bausteine, die Palette und eigene Bausteine in der App erstellen.
Ebenfalls in Vorbereitung: eine Online-Demo, die Windows-App, eine Anleitung zur KI und eine
Anleitung für eigene Bausteine.

### Bekannte Grenzen

- Neu laden oder Schließen des Tabs verwirft, was nicht gesichert ist; der Browser fragt vorher.
  Erst speichern.
- Ein LV aus „LV aus PDF lesen“ mit einer Position ohne Menge geht mit leerer Einheit nach GAEB;
  dieser Fall ist nicht gegen das XSD geprüft.
- Alle Regelwerte (Abzugsregeln, Prüfschwellen) sind vorbelegte Platzhalter, kein Normtext; der
  Planer bestätigt sie.
- Den Projektordner verbinden geht in Chrome und Edge; Firefox und Safari laden stattdessen herunter.
- GAEB wie in 0.1.0: gegen das XSD 3.3 geprüft, in einer AVA eingelesen; Dateien vor dem Versand in
  der eigenen AVA öffnen. Die Oberfläche ist deutsch.

---

*English:* Beta 0.2.0, still a beta: expect errors. The same three files as 0.1.0, version 0.2.0. New:
one surface with a design system and four skins (Standard, System OS, System MS, Architekt; dark view
for all but System MS); the catalogue in ten families and five kinds; one data kind „Liste“ and a
block „Liste“ for every table; „LV ausgeben“ writes every LV format as ticked; „Herstellertexte
neutralisieren“; „LV aus PDF lesen“ reads a printed LV from a PDF with text; files are loaded at a
workflow's IN into the project's Ablage and saved in the project file; a workflow's inputs can be
chosen on its page; the new fictional example Kita Lerchenbühl behind „Beispiel laden“. Project
format `lvstudio/7`: project files from 0.1.0 are refused with one sentence. The check „Normverweis
ohne Ausgabe“ is gone. Known limits: reloading or closing the tab loses unsaved work (the browser
asks first); an LV read from a PDF with a position without quantity goes to GAEB with an empty unit,
not checked against the XSD; rule values are placeholders; the project folder needs Chrome or Edge.

## Beta 0.1.0 — erste öffentliche Fassung

**Ein offener Baukasten für Leistungsverzeichnisse mit nachvollziehbaren Mengen**: eine einzige
HTML-Datei, die im Browser läuft, ohne Installation, ohne Konto, ohne Cloud. Die App sendet nichts.
Lizenz AGPL-3.0-or-later, eine Fassung für alle (siehe [NOTICE](NOTICE)).

### Herunterladen

Aus dem [GitHub-Release](https://github.com/learn-by-making/lv-studio/releases):

- **`lv-studio.html`**: die ganze App. Herunterladen, doppelklicken, arbeiten; auch offline.
- **`lv-studio-wandler.html`**: kleiner Helfer zum Umwandeln von Excel, CSV, PDF, Word und GAEB.
- **`lv-studio-pdf.html`**: kleiner Helfer, um Pläne als PDF anzusehen, zu messen und zu markieren.
  Markierungen bleiben nur in dieser Sitzung.

Eine Online-Demo und die Windows-App kommen mit der nächsten Beta.

### Was die Beta kann

- **Eine Oberfläche, der Rahmen** (0066): oben die LVs des Projekts, „Unterlagen“ (was geladen ist,
  und der Projektordner), „Offene Punkte“ und eine Karteikarte je Workflow; Fenster für Stationen,
  Fahrplan, Baukasten und Eigenschaften, die andocken oder frei schweben, auch auf dem zweiten
  Bildschirm; in der Mitte das LV-Raster im Tabellen-Look mit Baum-Ansicht, Langtext und
  Eingabemodus.
- **Die LV-Erstellung je Gewerk als ein Graph** (0067): Workflows als Knoten mit IN und OUT; der
  Fahrplan zeigt dasselbe als Liniennetz, in den Farben der Bausteinfamilien.
- **Baukasten**: Bausteine in vierzehn Familien mit ihren Farben; „Baustein hinzufügen“ in festen
  Spalten je Familie, ein Klick auf einen Anschluss zeigt nur passende Bausteine; Zustand am Knoten
  (⊗ Fehler, ! zu prüfen, ↻ nicht aktuell), immer mit Wort.
- **Mengen mit Herkunft**: aus Raumliste, Tür- und Einbautenliste, Excel-Tabellen (mit Blattwahl)
  und vorhandenen LVs; „Listen → LV“ und „Mengen zuordnen“ mit eigener Seite. Jede Menge nennt
  ihre Räume und eine Formel in Worten; was fehlt, bleibt leer und wird genannt.
- **Laden rechnet nicht von selbst** (0068): nach dem Laden ist alles Abhängige „nicht aktuell“, bis
  man aktualisiert; ein Export eines nicht aktuellen LV fragt einmal.
- **Texte und Prüfungen**: Vorbemerkungen, Projektbeschreibung, Herstellertexte und Leitfabrikate,
  produktneutrale Texte; Mengen- und Produktcheck, die nur melden.
- **Gliederung**: Titel und Untertitel aus der Werkzeugleiste und dem Kontextmenü einfügen, mit
  Vorschau der neuen OZ.
- **Der Projektordner**: geladene Dateien werden hineinkopiert und mit ihrem Stand verknüpft,
  Ausgaben landen im Ordner des Gewerks mit einer `herkunft.json` daneben.
- **Ausgabe**: GAEB DA XML X81, X82 und X83, PDF, Excel und CSV.
- **Grundlagenregister und Vorlagenbibliothek** als Seiten im Rahmen; PDF-Pläne ansehen.
- **„Über LV-Studio“** mit Version, Lizenz, dem Hinweis „Beruht auf LV-Studio von learnbymaking
  (learnbymaking.com)“, dem Ort des Quellcodes und dem geprüften Stand von GAEB.
- **Ein PDF, das sich nicht öffnen lässt, sagt das** und bietet „Erneut versuchen“, statt ewig zu
  laden; PDFs öffnen auch aus der Datei heraus (`file://`).
- Als Beispiel das **Bürohaus Lindenhof** (alle Daten erfunden).

### In Vorbereitung

In der Beta nicht angeboten, im Baukasten grau mit „in Vorbereitung“ (0069): IFC-Modelle und die
BIM-Prüfung, Vergabe und Abrechnung, der AVA-Datenaustausch, die Palette, eigene Bausteine in der App
erstellen und einige Bausteine, die noch keine Seite im Rahmen haben. Ein Projekt, das sie schon
enthält, rechnet sie weiter.

### Bekannte Grenzen

- **GAEB**: gegen das XSD 3.3 geprüft und mehrfach in eine AVA eingelesen; der Rückweg (ein LV, das
  in der AVA war, kommt mit denselben Positionen zurück, zugeordnet über die OZ) ist mit einem
  AVA-Programm geprüft. Dateien vor dem Versand in der eigenen AVA öffnen. Offene Fragen: [`docs/open-questions-gaeb.md`](docs/open-questions-gaeb.md).
- Alle Regelwerte (Abzugsregeln, Prüfschwellen) sind vorbelegte Platzhalter, kein Normtext.
- Der Projektordner braucht Chrome oder Edge; Firefox und Safari laden stattdessen herunter.
- KI ist experimentell und aus, bis sie eingerichtet wird. Die Oberfläche ist deutsch.

---

*English:* Beta 0.1.0, the first public version. One HTML file (`lv-studio.html`) that runs in the
browser, offline, and sends nothing, plus two helpers (`lv-studio-wandler.html`,
`lv-studio-pdf.html`). One surface (the frame), one graph per trade with workflows as nodes, quantities
traceable to the room, loading never silently recalculates. GAEB X81/X82/X83 validates against XSD 3.3
and has been imported into an AVA several times; the way back is tested with one AVA program. IFC, award and
billing, AVA data exchange, the palette and creating own blocks are in preparation. Licence
AGPL-3.0-or-later. An online demo and the Windows app come with the next Beta.
