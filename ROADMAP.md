# Roadmap

Reihenfolge, keine Termine. Was oben steht, kommt zuerst. Vorschläge und Mitarbeit sind
willkommen, siehe [CONTRIBUTING.md](CONTRIBUTING.md). Was sich je Version geändert hat, steht in
[CHANGELOG.md](CHANGELOG.md), warum es so gebaut ist, in [docs/ENTSCHEIDUNGEN.md](docs/ENTSCHEIDUNGEN.md).

## Jetzt: Beta 0.2.1

- Fünf Offline-Dateien: `lv-studio.html`, die Helfer `wandler.html` und `pdf-werkzeug.html`, dazu
  LV-Studio und PDF-Werkzeug je mit Texterkennung. Frei unter AGPL-3.0-or-later, eine Fassung für
  alle.
- LV-Erstellung je Gewerk als Workflow aus Bausteinen, der wirklich ausgeführt wird. Fahrplan und
  Baukasten zeigen, welcher Ausgang in welchen Eingang fließt.
- Mengen aus Raumliste, Tür- und Fensterlisten, Einbauten, Excel-Tabellen und vorhandenen LVs;
  jede Menge bis zum Raum zurückverfolgbar. Prüfungen melden nur, sie ändern nichts.
- Das LV in bis zu vier Ebenen, mit Texten an jeder Stelle, Ständen und Teil-LVs.
- Laden rechnet nicht von selbst; das LV zeigt „nicht aktuell“, bis man aktualisiert.
- Dateien werden am Eingang eines Workflows geladen und liegen in der Ablage des Projekts.
- Ein gedrucktes LV aus einer PDF lesen („LV aus PDF lesen“).
- Positionen und Texte aus einer Vorlage übernehmen („Übernehmen“), zwei LVs vergleichen
  („LV-Vergleich“).
- Preise: „Preise lesen“ aus Angeboten, Preisspiegel, die eigene Preisdatenbank und „In
  Preisdatenbank übernehmen“.
- BIM-Modell: IFC-Ansicht (Grundriss und Axonometrie) und Modell → Liste (Räume, Türen oder Bauteile
  aus dem IFC-Modell).
- Vergabeterminplan: die Termine der Vergabe je Los.
- AVA-Datenaustausch in der Ausgabe: Versand, Rundreise-Test und Rücklauf.
- GAEB X81, X82 und X83 (gegen XSD 3.3 geprüft, in einem AVA-Programm ohne Fehler eingelesen, der
  Rückweg über die OZ geprüft), PDF, Excel, CSV.
- Vier Skins zur Wahl (Standard, System OS, System MS, Architekt), alle außer System MS mit
  dunkler Ansicht.
- Der verknüpfte Projektordner.
- Kita Lerchenbühl und Realschule Am Kiebitzhang als Beispiele, mit geführter Demo.

## Als Nächstes

1. **Eigene Bausteine bauen**: Ein Baustein ist eine beliebige Funktion, die ein Büro braucht. Man
   baut ihn sich, etwa mit Claude Code, und verbindet ihn mit den anderen: Sein Ausgang geht in den
   Eingang des nächsten.
2. **Die Bausteine, die in 0.2.1 „in Vorbereitung“ sind:**
   - BIM-Modell: BIM-Prüfung, Modellvergleich
   - LV: LV-Morph, Leistungsfächer, Normverweise
   - Kosten: Kostengruppen DIN 276
   - Messliste (eine Tabelle, die draußen ausgefüllt wird und ohne Spaltenraten zurück ins Projekt
     kommt)
   - KI: KI lokal, KI im Browser, Claude über MCP. KI schlägt immer nur vor.
   - dazu Vergabe und Abrechnung, Formblätter und die Palette
3. **Online-Demo**: LV-Studio im Browser ausprobieren, ohne etwas herunterzuladen.
4. **Windows-App**: LV-Studio in einem eigenen Fenster.

## Danach

1. **Windows-App für die tägliche Arbeit**: geänderte Quelldateien selbst bemerken, zuverlässig auf
   Netzlaufwerken arbeiten, direkt in die Projektdatei speichern, `.lvstudio` per Doppelklick
   öffnen; ein signierter Installer mit Updates.
2. **Große LVs**: mit 2.500 Positionen und mehreren Gewerken messen und schneller machen.

## Später

- **Weitere GAEB-Phasen schreiben**: X84, X86 und Aufmaß DA11 (gelesen werden sie schon).
- **`lvstudio-lv/1` wieder einlesen** und Terminpläne aus Microsoft Project lesen.
- **Positionen im Modell markieren**: eine Position anklicken, und ihre Bauteile leuchten in der
  IFC-Ansicht auf, und umgekehrt.
- **3D-Ansicht frei drehen**, mit einer offen lizenzierten Bibliothek, ohne Netz.
- **Spracheingabe als Baustein**: diktieren und Befehle sagen, die Erkennung läuft lokal.
- **Kleinere Lücken im Baukasten**: einen Anschluss wieder entfernen, BCF als Berichtsformat, eine
  Termine-Ausgabe.
- **Aufmaß und Nachträge am Tablet**, als Teil der Abrechnung.
- **Kollisions- und Abstandsprüfung** im BIM, erst mit einem exakten Geometriekern.
- **Barrierefreiheit**: Bedienung mit Tastatur und Screenreader.
- **Englische Oberfläche.**

## Fachfragen

Manches braucht Fachleute mit der Norm oder der Software in der Hand: GAEB-Elemente,
VOB/C-Abzugsregeln, Vergaberecht. Diese Fragen stehen in
[docs/open-questions-gaeb.md](docs/open-questions-gaeb.md) und werden als Issue „Fachfrage“
gestellt, nicht aus dem Gedächtnis beantwortet.
