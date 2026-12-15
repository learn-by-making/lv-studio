# Names in code

Code is English: functions, types, fields, parameters, files, packages, `data-` attributes, text
keys. What the planner reads is German: UI strings, messages, reasons, log lines, help texts.

## What stays German

- **Stored string values** (position kinds, status words, block ids, phase keys …) and the other
  stored names listed in [`scripts/rename/persisted.md`](../scripts/rename/persisted.md). Renaming
  one changes the file format: new `SCHEMA_VERSION`, migration and test.
- **Exchange formats** `lvstudio-positionen/1`, `lvstudio-lv/1`, `lvstudio-baustein/1`.
- **Proper names and standards**: GAEB terms (`oz`, `X83`), DIN/VOB/ATV, `LV`, `IFC`, `BIM`, `STLB`.

A new stored field gets an English name.

## Glossary

The English word the code uses for each domain term. A term not listed: translate plainly and add
it here in the same commit.

| UI word (German) | Code | UI word (German) | Code |
|---|---|---|---|
| Stapel (the stack, not the layout) | `stack` | Gewerk | `trade` |
| Phase | `phase` | Ablaufphase | `ProcessPhase` |
| Workflow | `workflow` | Baustein | `block` |
| Knoten | `node` | Kabel | `wire` |
| Anschluss | `port` | Familie | `family` |
| Kürzel | `code` | Station | `station` |
| Schritt | `step` | Fahrplan (steps of a track) | `timetable` |
| Liniennetz / Fahrplan-Bild | `transitMap` | Ebene | `level` |
| Verschachtelung | `nesting` | Eingang / Ausgang (node, port) | `input` / `output` |
| Zufluss | `inflow` | Ausgang (named output of a track) | `output` |
| nachziehen | `catchUp` | veröffentlichen | `publish` |
| Lauf | `run` | Zustand | `state` |
| fertig / offen / fehlt / wartet | `done` / `open` / `missing` / `waiting` | veraltet | `stale` |
| Prüfpunkt | `checkpoint` | festgehalten („Ergebnis festhalten“, was „eingefroren“) | `frozen` |
| Arbeitsbaustein | `workBlock` | Oberfläche | `surface` |
| Baukasten | `kit` | Seite | `page` |
| Fenster | `window` | Ansicht | `view` |
| Schalter | `switch` (`switches`) | Reiter (a tab) | `tab` |
| Gestaltung | `design` (`useDesign`) | Zettel | `slip` |
| Werkzeug | `tool` | Hilfe | `help` |
| Tipp | `tip` | Anker | `anchor` |
| LV / Leistungsverzeichnis | `lv` | Position | `position` |
| Positionsart | `positionKind` | Titel (LV) | `title` |
| Los | `lot` | Kurztext / Langtext | `shortText` / `longText` |
| Menge / Mengen | `quantity` / `quantities` | Einheit | `unit` |
| Preis / Einheitspreis | `price` / `unitPrice` | Schätzpreis | `estimatedPrice` |
| Gesamtpreis | `totalPrice` | Kostengruppe | `costGroup` |
| Kostenberechnung | `costCalculation` | Kostenabgleich | `costCheck` |
| Vorbemerkungen | `preliminaryNotes` | Projektbeschreibung | `projectDescription` |
| Gliederung | `structure` | Zulage | `addOn` |
| Bedarfsposition / Wahlposition | `contingencyItem` / `alternativeItem` | Leitfabrikat | `referenceProduct` |
| Produkt / Hersteller | `product` / `manufacturer` | Neutralisieren | `neutralise` |
| Raum / Räume | `room` / `rooms` | Raumliste | `roomList` |
| Tür / Türliste | `door` / `doorList` | Einbau | `fixture` |
| Fläche | `area` | Boden / Wand / Decke / Sockel | `floor` / `wall` / `ceiling` / `skirting` |
| Bauteil | `component` | Bauteilvorgaben | `componentSpecs` |
| Flächengewerke | `surfaceTrades` | Mengenfächer | `quantityFan` |
| Leistungsfächer | `serviceFan` | Listen → LV | `listToLv` |
| Aufmaß | `measurement` | Abrechnung | `billing` |
| Nachtrag | `changeOrder` | Rechnung | `invoice` |
| Vergabe | `award` | Angebot | `bid` |
| Preisspiegel | `bidComparison` | Auftrag / Auftrags-LV | `contract` / `contractLv` |
| Rückimport | `reimport` | Lese-LV | `proofLv` |
| Termine / Terminplan | `dates` / `schedule` | Vergabeterminplan | `awardSchedule` |
| Befund | `finding` | Hinweis | `hint` |
| Notiz | `note` | Offene Punkte | `openItems` |
| Grundlagen | `foundations` | Vorlage | `template` |
| Projektvorlage | `projectTemplate` | eigene (settings layer) | `own` |
| Regel / Regelwert | `rule` / `ruleValue` | Wert | `value` |
| bestätigen / bestätigt | `confirm` / `confirmed` | vorbelegt | `preset` |
| Quelle | `source` | Herkunft / Lebenslauf | `provenance` / `lineage` |
| Prüfsumme | `checksum` | Fassung | `version` |
| Ablage | `filing` | Sicherung | `backup` |
| Zwischenstand | `snapshot` | Ergebnis | `result` |
| Meldung | `message` | Grund | `reason` |
| Fehler | `error` | Warnung | `warning` |
| anlegen | `create` | entfernen / löschen | `remove` / `delete` |
| umbenennen | `rename` | laden / speichern | `load` / `save` |
| einlesen | `read` | ausgeben / Export | `export` |
| zurückschreiben | `writeBack` | übernehmen | `adopt` |
| jetzt / wann / wer / am | `now` / `when` / `who` / `at` | gesehen | `seen` |
| Planer | `planner` | Büro | `office` |
| Sitzung | `session` | Beispiel / Beispiele | `example` / `examples` |
| KI | `ai` | Datei | `file` |
| Arbeitsstand | `workState` | Ausführungsbeschreibung | `executionDescription` |
| Summe / Summenregel | `sum` / `SumRule` | Lücke | `gap` |
| Positionsart (kind of position) | `PositionKind` (`kind`) | Sonderart | `specialKind` |
| Verlauf (undo stack) | `History` | Löschung | `Deletion` |
| Pfad (KI) | `path` | Herkunft (KI, Wert) | `provenance` |
| Verweis | `reference` | Betrag | `amount` |
| Rolle eines Bausteins (erzeuger/filter …) | `role` (`BlockRole`) | Übersicht | `overview` |
| Anschlussformat (liste/ifc …) | `PortFormat` | Stand (Baustein: Vorschau/geplant) | `stage` |
| Zusatzkatalog | `ExtraCatalogue` | Farbe | `colour` |
| Einordnung | `classification` | Fundstelle | `FoundBlock` |
| Kürzel (Abkürzung im Text) | `abbreviation` | zusammenklappen / aufklappen | `collapse` / `expand` |
| Quantisierung | `quantisation` | Modul / Modulgedächtnis | `module` / `ModuleMemory` |
| Quellwert | `sourceValue` | Zwischenablage | `clipboard` |
| Verlauf (Undo) | `history` | Hinweistext | `hintText` |
| Handschicht / Preisschicht | `manualLayer` / `priceLayer` | Stundenlohn | `hourlyRate` |
| Fehler (Meldung) | `error` (`failure` where `error` is taken) | Anteil | `share` |
| Textelement | `textElement` | Stand (Zustand eines Dings) | `state` |
| Vorlauf (Zeit zwischen Zuschlag und Ausführung) | `leadTime` | Abgleich (AVA) | `comparison` |
| Bieter | `bidder` | Formblatt / Vergabemappe | `formSheet` / `awardFolder` |
| Positionsdatei | `positionsFile` | Zuschlag (Preisaufschlag) | `surcharge` |
| Annahme | `assumption` | Kandidat / Kriterium (Produktmatrix) | `candidate` / `criterion` |
| Referenz | `reference` | Hervorhebung (IFC) | `highlight` |
| Szene | `scene` | Normverweis | `standardReference` |
| Nebenleistung | `ancillaryService` | Preisdatenbank | `priceDatabase` |
| Postfach | `mailbox` | eigene Bausteine | `ownBlocks` |
| Zuordnung | `assignment` | Fluss (Ansichten der Spuren) | `flow` |
| Netz (Projektnetz) | `net` (`projectNet`) | Aufgabe / Aufgabengruppe | `task` / `TaskGroup` |
| Vorgabe (Standardwert) | `preset` (`DEFAULT_…`) | Platz (Ort in der Matrix) | `Place` |
| Rang | `rank` | Anlass (kurze Begründung einer Fassung) | `occasion` |
| Kenntnisnahme | `Acknowledgement` | Veröffentlichung | `Publication` |
| Bau (Phase) | `construction` | Eingabe (Parameterobjekt) | `input` (`TradeInput`) |
| Treffer | `hit` / `hits` | Gedächtnis | `memory` |
| Leser (liest einen Zufluss) | `reader` | Arbeitsschritt der Fahrplan-Zeile (Zustand, Zahl) | `state`, `count` |
| Gewerke einer Zeile (offen/aktiv) | `open`, `active` | Inhalt einer Spur (`.gbn`) | `content` |
| verarbeitet (Fassung je Zufluss) | `processed` | von (Verfasser einer Notiz, eines Punkts) | `by` |
| von / nach (Zufluss) | `from` / `to` | Geltung (eines Hinweises) | `scope` |
| Losnummer | `lot` | Termine (Werkzeug) | `dates` |
| BIM-Prüfung | `bimCheck` | Bauablauf (Plan aus Bauablauf-Studio) | `constructionPlan` |
| Preisindex | `priceIndex` | angelegt / geändert (Zeitstempel) | `created` / `changed` |
| Reihenfolge | `order` | Wann (`jetzt`, `wer`) | `When` (`now`, `who`) |
| Tipps aus / Module aus / gesehen | `off` / `modulesOff` / `seen` | Normen (eigene Liste) | `standards` |
