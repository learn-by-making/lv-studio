# Änderungen

Alle nennenswerten Änderungen an LV-Studio. Neueste Version oben.

## Beta 0.2.1

Immer noch eine Beta, die dritte öffentliche Fassung. Fehler sind zu erwarten. Jetzt fünf Dateien:
LV-Studio, Wandler und PDF-Werkzeug, dazu LV-Studio und PDF-Werkzeug je mit Texterkennung. Die
Dateien der beiden Werkzeuge heißen jetzt nach ihrem Programm: `wandler.html` (bisher
`lv-studio-wandler.html`) und `pdf-werkzeug.html` (bisher `lv-studio-pdf.html`).
**Projektdateien aus 0.2.0 lassen sich in 0.2.1 nicht öffnen** (neues Projektformat `lvstudio/9`);
die App sagt das in einem Satz.

### LV-Studio (`lv-studio.html`, `lv-studio-texterkennung.html`)

#### Das LV

- **Gliederung in bis zu vier Ebenen.** Gliederungspunkte davor, danach und darunter einfügen;
  Gliederungspunkte und Positionen über Ebenen ziehen oder mit Alt und den Pfeiltasten verschieben.
  Wo das nicht geht, steht der Grund an der Stelle. Die Einstellung „Gliederung“ legt Stellen und
  Schritte je Ebene fest. Eine Summenzeile folgt jedem Gliederungspunkt, im LV und im PDF.
- **Texte an jeder Stelle:** am Anfang des LV, neben Gliederungspunkten und zwischen Positionen
  („Text davor“, „Text danach“). Es gibt nur noch eine Art von Text.
- **GAEB in vier Ebenen:** Gliederung und Texte gehen an ihrer Stelle in die GAEB-Datei und kommen
  beim Einlesen so zurück. Eine ungleich tiefe Gliederung wird gemeldet, nichts wird verschoben.
- **Stände des LV:** „Stand sichern“ mit einem Namen, und von selbst bei jedem „LV ausgeben“. Über
  der Tabelle steht, was seit dem letzten Stand neu, geändert oder nicht mehr im LV ist. Ein Stand wird nie
  verändert; zwei Stände lassen sich vergleichen.
- **Teil-LVs:** Jedes LV behält seine eigenen Änderungen von Hand. Nimmt ein LV mehrere Teil-LVs
  auf, steht jedes unter einem eigenen Gliederungspunkt, und jede Position nennt ihr Teil-LV.
- **Texteditor mit Feldern** für Vorbemerkungen, Projektbeschreibung und Texte im LV: fett,
  Aufzählungen und nummerierte Listen in drei Ebenen, Felder aus den Projektangaben („Feld
  einsetzen“), der Bezug auf eine andere Position („Bezug einsetzen“). GAEB und PDF übernehmen fett
  und Listen. Ein Text geht als Word, Text oder Markdown hinaus oder als Vorlage in die Bibliothek.
- **Der eigene Text bleibt:** Ändert sich die Quelle unter einem selbst geschriebenen Text, steht
  „Quelle geändert“ da, mit „Quelle übernehmen“ und „Meinen Text behalten“.
- **Spaltenbreiten** an der Kante ziehen, in der LV-Tabelle, in „Offene Punkte“ und im
  Positionsfächer.

#### Listen, Mengen und Preise

- **Positionsfächer in „Listen → Positionen“:** je Spalte wählen, ob sie Positionen trennt, eine
  eigene Position ergibt, eine Zulage ist oder nur im Text steht; die Zahl der Positionen steht
  sofort daneben. Der Text kommt aus einer Positionsvorlage mit Feldern; ein Feld ohne einheitlichen
  Wert wird gemeldet, nichts wird geraten.
- **Legenden:** Eine Spalte mit Abkürzungen bekommt im Baustein „Liste“ ihre Legende (etwa „KAU“ für
  Kautschuk); die Positionsvorlage setzt den Wert ausgeschrieben ein. Eine unbekannte Abkürzung
  bleibt, wie sie steht, und wird gemeldet.
- **Mengenfächer in drei Fenstern** (Eingang, Filter, Ausgang), mit eigenen Mengen und Filtern.
- **Preisdatenbank** unter „Eigene Einstellungen“, mit Beispielpreisen und Suche. „Schätzpreise
  übernehmen“ macht bestätigte Schätzpreise zu Einheitspreisen mit Quelle; ein Preis von Hand wird
  nicht überschrieben, ein fehlender bleibt leer.
- **Verwendung einer Datei am Eingang** (Standard, Ausschreibungs-LV, Angebot, Vorlagen-LV,
  Vergleichs-LV): Danach richten sich „Preise lesen“, Preisspiegel, „Übernehmen“ und „LV-Vergleich“.

#### Bausteine und Workflows

- **Neu in der Beta:** IFC-Ansicht (Grundriss und Axonometrie, Elemente per Klick), Modell → Liste
  (Räume, Türen oder eine IFC-Klasse als Liste), Übernehmen (Positionen einer Vorlage übernehmen,
  prüfen oder verwerfen), LV-Vergleich, In Preisdatenbank übernehmen, Vergabeterminplan (die Termine
  der Vergabe je Los, rückwärts vom Ausführungsbeginn), Preise lesen (die Preise der Angebote je
  Bieter) und Bezugspositionen finden (Vorschläge aus ähnlichen Langtexten).
- **Acht fertige Workflows** im Plus, etwa „Räume → Bodenbelag-LV“, „Türliste → Positionen“,
  „Gedrucktes LV übernehmen“ und „Angebote vergleichen“; dazu „Leerer Workflow …“.
- **Jede Bausteinseite** zeigt links, was ankommt, rechts, was hinausgeht, darüber Zustand und ↻.
- **„Ergebnis festhalten“** mit der Stecknadel neben ↻ (bisher „einfrieren“). **Der Prüfpunkt** ist
  ein eigener Bereich in „Eigenschaften“, überall zu setzen, wo ein Baustein gewählt ist.
- **Der Baukasten ist ein Fenster** (angedockt, schwebend, Vollbild) mit einem Rechtsklick-Menü auf
  Baustein, Workflow, mehreren Bausteinen und Kabel („Umbenennen“, „Löschen“, „Zu einem Workflow
  zusammenfassen …“, „Verbindung lösen“). Ein Doppelklick öffnet die Seite eines Bausteins.
- **Fahrplan und Baukasten zeigen dieselbe Ebene**; die Linien des Fahrplans tragen die Farbe ihrer
  Datenart. Das Fenster „Workflow“ sortiert nach Ablauf, Art oder Zustand.
- **Workflow-Tabs mit ×** wie im Browser, mit Rückfrage. Ein Klick auf IN oder OUT zeigt dessen
  Dateien.
- **Geführte Demo:** „Demo starten“ an beiden Beispielen; ein Kasten zeigt, wo zu klicken ist, und
  „weiter“ führt den Schritt aus.
- **Zweites Beispiel Realschule Am Kiebitzhang** (Bodenbelagsarbeiten) neben der Kita Lerchenbühl;
  alle Daten erfunden. In der Kita stehen die Türen unter „Türen“, mit Zulagen für Türschließer.

#### Oberfläche

- **Befehle hinter Strg+K:** jede Funktion als „Gegenstand: Tätigkeit“, mit ihrer Taste.
- **Hinweise als Tooltip** und kurz an der Stelle, wo etwas geschieht; der Schalter „Hinweise“ (☰,
  Strg+K, Einstellungen) blendet sie aus.
- **Fenster stapeln sich**, Tabellen reichen bis an den Rand der Mitte, „Offene Punkte“ ist eine
  Tabelle zum Sortieren und Filtern.
- **Projekt-Browser** in der linken Leiste; eine Vergabeeinheit wird dort mit Doppelklick
  umbenannt. „Zuletzt geöffnet“ und „Zur Startseite“ stehen unter ☰.
- **Ungespeicherte Arbeit geht nicht mehr verloren:** Die Sicherung in diesem Browser enthält das
  ganze Projekt; nach einem Neuladen bietet die Startseite sie an („Wiederherstellen“).
- **Eigenes Logo** in den Einstellungen, in LV-Studio, Wandler und PDF-Werkzeug.
- **Wörter:** Die Darstellung heißt „Aussehen“, die Karteikarten oben heißen „Tabs“.
- **`lv-studio-texterkennung.html`** ist dieselbe App mit der Texterkennung des PDF-Werkzeugs für
  gescannte Seiten; die Datei ist größer.
- **Behoben:** Ein gedrucktes LV zeigt € „ “ – — • wieder richtig statt „?“. Der Baukasten springt
  beim ersten Klick nicht mehr. Die Spalte „Langtext“ bleibt in einer schmalen Tabelle sichtbar.
  Änderungen auf Projektebene zählen als ungespeichert.

### Wandler (`wandler.html`)

- **Neue Oberfläche** wie LV-Studio, ein Tab je Umwandlung. Quelle → Ziel in drei Spalten: die
  Dateien, die Vorschau der Quelle und die des Ziels, mit Zoom; die Linien zwischen den Spalten
  lassen sich ziehen.
- **Ein IFC-Modell wird vollständig ausgelesen:** nach Excel ein Blatt je Klasse mit jeder
  Eigenschaft und Menge, dazu Gebäudestruktur und Typobjekte, Zahlen genau. Der Bericht zählt nach,
  was in der Datei steht und was übertragen wurde, und nennt, was nicht übertragen wird.
- **„Ablage verknüpfen …“:** ein Ordner mit „Quelldateien“ und „Umgewandelt“; gespeichert wird nie
  über eine vorhandene Datei.
- **Speichern:** „Speichern“ schreibt alle Tabs als Umwandlungsdatei (`*.umwandlung.json`, ohne die
  Dateien), „Speichern mit Dateien …“ ein ZIP mit den Dateien, „Tab speichern unter …“ einen Tab.
- **Tabs benennen** mit Doppelklick oder F2. **„Beispiel öffnen“** öffnet drei erfundene Dateien.
- IFC als Ziel ist in Vorbereitung.

### PDF-Werkzeug (`pdf-werkzeug.html`, `pdf-werkzeug-texterkennung.html`)

- **Neue Oberfläche** wie LV-Studio, ein Tab je PDF, vier Arbeitsweisen: Ansehen, Markieren, Messen,
  Kommentieren. **Markierungen speichern und laden** als eigene Datei neben der PDF
  (`….markierungen.json`); die PDF bleibt unverändert.
- **Messen:** Länge, Polylinie, Fläche, Umfang, Zählen, Winkel, Radius und Durchmesser, Abzüge in
  einer Fläche, ein Maßstab je Ausschnitt. Jede Menge mit Rechenweg in Worten.
- **Höhe (Z):** Länge mit Höhe ergibt eine Wandfläche, Fläche mit Höhe ein Volumen; die Höhe wird in
  der Zeile getippt oder am Werkzeug für alle folgenden Markierungen gesetzt.
- **Die Liste „Markierungen“:** eigene Spalten mit Formeln, verschiebbare Linien zwischen den
  Spalten, Summen nach Betreff, Raum, Ebene oder Seite; Ausgabe als Excel und CSV.
- **Werkzeugkasten:** eine eingestellte Markierung als Werkzeug speichern und als Datei
  weitergeben. Farben wählt man an Farbfeldern.
- **„Raum per Klick“:** Ein Klick in einen Raum schlägt seine Fläche aus den Wandlinien vor,
  Öffnungen werden überbrückt und genannt. Ohne geschlossene Grenze kein Vorschlag.
- **„Gleiche finden“:** ein Symbol einrahmen; gleiche Stellen werden vorgeschlagen, auch gedreht,
  skaliert oder gespiegelt. Gezählt wird erst, was man übernimmt.
- **Planstände vergleichen:** zwei Seiten übereinander in zwei Farben, an Punktpaaren ausgerichtet.
- **Markierungen in die PDF schreiben** als Anmerkungen, die andere PDF-Programme zeigen, oder „fest
  eingebrannt“ als Teil der Seite. Anmerkungen anderer werden gelesen und lassen sich übernehmen.
- **Kommentare** mit Status und Antworten, „alle als erledigt markieren“; „Bericht (PDF)“ mit einem
  Bildausschnitt je Eintrag.
- **Seiten** einfügen, verschieben, drehen, löschen, herausnehmen und teilen, immer in eine neue PDF;
  die Markierungen gehen mit. „Seiten benennen …“ liest den Plankopf, daraus eine Planliste.
- **Tipps** beim ersten Öffnen; **„Beispiel öffnen“** mit einem erfundenen Ausführungsplan 1:50.
- **Texterkennung** in `pdf-werkzeug-texterkennung.html`: liest den Text gescannter Seiten im
  Browser, ohne Netz, nichts wird gesendet. Erkannter Text lässt sich suchen, markieren und
  zitieren und heißt überall „erkannt, nicht geprüft“; eine Zahl daraus wird nie Maßstab oder Menge.
  Dahinter stehen `tesseract.js` und `tesseract.js-core` (Project Naptha und Mitwirkende,
  Apache-2.0) mit Tesseract OCR (Apache-2.0) und den deutschen Sprachdaten aus `tessdata_best` des
  Tesseract-Projekts (Apache-2.0).
- **Schwärzen** ist in Vorbereitung: zu sehen, aber nicht wählbar.

### Bekannte Grenzen

- Projektdateien aus 0.2.0 und 0.1.0 lassen sich nicht öffnen.
- Die GAEB-Gliederung in vier Ebenen und die Texte zwischen Positionen sind gegen das XSD 3.3
  geprüft und gültig, aber noch in keinem AVA-Programm eingelesen. Dateien vor dem Versand in der
  eigenen AVA öffnen. Ein Bezug auf eine andere Position steht in GAEB als Wortlaut.
- Die Sicherung ungespeicherter Arbeit liegt nur in diesem Browser. Erst speichern.
- Alle Regelwerte sind vorbelegte Platzhalter, kein Normtext; der Planer bestätigt sie.
- Den Projektordner verbinden geht in Chrome und Edge; Firefox und Safari laden herunter.
- PDF-Werkzeug: Eine Markierung ist vorerst mit keiner LV-Position verknüpft; eine Wandfläche aus
  einer Länge hat keine Abzüge für Öffnungen. Die Texterkennung liest Deutsch und kennt ×, ² und · nicht.
- In Vorbereitung bleiben BIM-Prüfung und Modellvergleich, der Leistungsfächer, Vergabe und
  Abrechnung, im AVA-Datenaustausch das Wiedererkennen von Positionen bei geänderter OZ, die
  KI-Bausteine, IFC schreiben und das Schwärzen.

---

*English:* Beta 0.2.1, still a beta: expect errors. Five files: `lv-studio.html`, `wandler.html`
(formerly `lv-studio-wandler.html`), `pdf-werkzeug.html` (formerly `lv-studio-pdf.html`), and
LV-Studio and the PDF tool with text recognition for scanned pages (`lv-studio-texterkennung.html`,
`pdf-werkzeug-texterkennung.html`; tesseract.js, offline). Project format `lvstudio/9`: files from
0.2.0 are refused with one sentence. LV-Studio: an outline of up to four levels, also in GAEB; texts
anywhere in the LV; saved states of the LV; Teil-LVs; a text editor with fields; legends; the
Positionsfächer; a price database; eight ready-made workflows; eight more blocks in the beta;
commands behind Ctrl+K; a guided demo and a second fictional example. Wandler and PDF tool: a new
surface; the Wandler reads IFC completely and saves conversions; the PDF tool measures heights and
volumes, finds rooms and symbols, compares plans, writes markings into a PDF and edits pages.
Redaction is in preparation. The four-level GAEB structure validates against XSD 3.3 but has not
yet been imported into an AVA program.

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
