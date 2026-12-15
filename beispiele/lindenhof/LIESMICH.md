# Bürohaus Lindenhof (fiktiv) — Durchgangsdemo · Projektvorlage **2d** (+ IFC)

> Die Dateien 01–07 liegen hier nur als Ergebnis; ihr Erzeuger ist nicht Teil dieses Repositorys.
> Nicht verwechseln mit den älteren Lindenhof-Dateien direkt in `beispiele/` (Test-Fixtures).

Alle Dateien beschreiben dasselbe fiktive Gebäude und passen zueinander. Sie sind zum Hineinziehen während der Demo gedacht. Alle Daten sind frei erfunden; Preise sind Kalkulationsansätze, keine Angebotspreise.

**Gebäude:** 3 Geschosse (EG, 1.OG, 2.OG), 36,0 × 15,0 m, Geschosshöhe 3,40 m, 37 Räume (Stand 01.10.), 1.620 m² Nettofläche, 69 Fenster, 41 Türen.

## Dateien

| Datei | Modul | Inhalt |
|---|---|---|
| `01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx` | Flächengewerke | 37 Räume: Nr., Bezeichnung, Ebene, NGF, Umfang, lichte Höhe, Beläge Boden/Wand/Decke, Sockel, Türen, Fenster. Titelzeilen über der Kopfzeile (Kopfzeile in Zeile 5), Überschriften bewusst uneinheitlich. |
| `02_Fensterliste_Lindenhof.xlsx` | Listen → LV | 69 Fenster (+1 Duplikat): Pos., Geschoss, Raum, Fassade, Typ F1/F2/F3, Maße in mm, Brüstung, Öffnungsart, Uw, Verglasung, Schallschutz, Sonnenschutz. |
| `03_Raumliste_Lindenhof_Stand-2026-10-14.xlsx` | Flächengewerke (Abgleich) | Geänderte Raumliste: 38 Räume. |
| `04_Lindenhof_Stand-2026-10-01.ifc` | IFC-Raumdaten | IFC4-Modell zum Stand der Raumliste vom 01.10.: Geschosse, 37 Räume (IfcSpace) mit Mengen und Belägen, Außenwände, Decken, Fenster, Türen. |
| `05_Lindenhof_Stand-2026-10-14.ifc` | IFC-Raumdaten (Abgleich) | IFC4-Modell zum Stand 14.10. Unveränderte Bauteile haben dieselbe GlobalId wie in Datei 04. |
| `06_Preisansaetze_Lindenhof.xlsx` | Preise | Blatt „Belaege“: EP je Belag/Leistung (€/m², €/m). Blatt „Fenster“: EP je Fenstertyp und Zulage Raffstore. |
| `07_Fremd-LV_Bodenbelag_Lindenhof.X81` | Qualitätsprüfung | Kleines „fremdes“ LV als GAEB DA XML 3.3 (X81, Leistungsbeschreibung unter Planern) mit eingebauten Fehlern. |
| `08_Preisliste_Bodenbelag_Lindenhof.xlsx` | Preise lesen, Schätzpreise | Preisliste eines fiktiven Bodenlegers (Stand 01.10.2026, netto): Kurztext, Einheit, EP, KG nach DIN 276 (324 Gründungsbeläge im EG, 353 Deckenbeläge im 1. und 2. OG). **Mit Lücken:** Sauberlaufzone, Linoleum-Hohlkehle und Anpassungsprofil Betonwerkstein „auf Anfrage“; Stundenlohn steht nicht darin. |
| `09_Referenz-LV_Bodenbelag_Lindenhof.X82` | Referenz-LVs (an IN geladen → Übernehmen) | Bodenbelagsarbeiten (DIN 18365) aus einem früheren fiktiven Projekt des Büros: vorbereitende Arbeiten, Linoleum, Teppich, Sauberlaufzone, Sockel. **X82 mit Einheitspreisen** (Kostenanschlag des Büros, Preisstand 2026; wo die Preisliste 08 die Position hat, deren Preis, Sauberlaufzone 268 €/m² und Hohlkehle 24,80 €/m eigene Ansätze). Mengen und Preise des alten Projekts; übernommen wird ohne Menge und ohne Preis. |
| `10_Leitfabrikate_Bodenbelag_Lindenhof.xlsx` | Produkte (Leitfabrikat-Liste) | Fiktive Hersteller und Produkte mit neutralen Kriterien; im Beispiel nicht geschaltet, zum Dazuschalten des Workflows „Produkte“. |
| `11_Tuerliste_Lindenhof_Stand-2026-10-01.xlsx` | Türliste, Listen → LV | Die **41 Türen aus Modell 04** (Name, GlobalId, Breite, Höhe gelesen, nicht erfunden), je Tür Flur und Raum, Belag beider Seiten aus Raumliste 01 und das Profil an der Schwelle. |
| `12_Eigene-Vorlage_Bodenbelag_Schutz-Stundenlohn.X81` | Vorlagenbibliothek | Eigene Vorlage ohne Mengen und Preise (X81): Belag schützen, Stundenlohn Bodenleger und Helfer. Wird beim Laden des Beispiels in die eigene Vorlagenbibliothek übernommen. |
| `13_Angebot_Bodenbau-Nord_Bodenbelag_Lindenhof.X84`, `14_Angebot_Belag-und-Boden-Sued_Bodenbelag_Lindenhof.X84`, `15_Angebot_Estrich-West_Bodenbelag_Lindenhof.X84` | Vergabe (Preisspiegel), AVA-Datenaustausch (Rücklauf) | Drei fiktive Angebote auf das X83 des Beispiels (Bodenbau Nord, Belag & Boden Süd, Estrich West): jede Position mit EP, die ohne Menge ohne `<Qty>`. Belag & Boden Süd ist am günstigsten. GAEB DA XML 3.3, gegen das XSD gültig. Für Schritt 8 der Demo-Prüfliste. |
| `16_Referenz-LV_Bodenbelag_Lindenhof.xlsx` | Vorbild für die Tabelle (Excel-Ansicht) | Dasselbe Referenz-LV wie 09, so wie ein Büro ein LV in Excel führt: ein Blatt, kurzer Kopf, eine Tabelle mit OZ, Kurztext, Langtext, Menge, Einheit, EP, GP; Titel fett mit ihrer Summe darunter, GP und Summen als Formeln, dünne graue Linien, Kopfzeile fixiert. Geschrieben von `beispiele/_referenz_lv_xlsx_erzeugen.ts` (`npx vite-node beispiele/_referenz_lv_xlsx_erzeugen.ts`) aus 09 mit dem GAEB-Leser und dem XLSX-Schreiber der App. Fiktiv. |

Die Dateien 08–12 hat ein Skript einmal mit den Lesern und Schreibern der App geschrieben; sie liegen hier, wie sie sind, und werden nicht mehr erzeugt. Die Angebote 13–15 schreibt der Rundreise-Test: `GAEB_PROBE_OUT=<ordner> npx vitest run packages/app-state/src/ava-round-trip.test.ts`, dann `rundreise_lindenhof_Angebot_1…3.X84` als 13, 14, 15 hierher kopieren; derselbe Test schlägt an, wenn sie nicht mehr zum LV passen.

## Beispiel „Bürohaus Lindenhof“ nach Fassung 2

Ein Gewerk, ein LV: **Bodenbelag**. Die LV-Erstellung besteht aus Workflows:

| Workflow | Bausteine | Dateien |
|---|---|---|
| Planung auswerten | IN → Raumliste, Türliste | 01, 11 |
| Positionen | Vorlagenbibliothek · IN → Übernehmen → LVZ „Positionsliste“ | 12, 09 |
| Mengen | Flächengewerke (Räume, Türen) → Mengen zuordnen ← Positionsliste · Listen → LV (Türliste als Liste der Schwellen) | 01, 11 |
| Teil-LV Böden | LVZ ← Mengen zuordnen → Schätzpreise | 08 |
| Teil-LV Türen | LVZ ← Listen → LV → Preise lesen | 08 |
| Texte | Vorbemerkungen, Projektbeschreibung | Demo-Texte |
| LV zusammenstellen | LVZ „LV Bodenbelag“ (Haupt-LV) ← die zwei Teil-LVs, je unter einem eigenen Gliederungspunkt der obersten Ebene (1 Teil-LV Böden, 2 Teil-LV Türen); Schätzpreise füllen die Lücken | 06 |
| Ausgabe | GAEB X83, PDF, AVA-Datenaustausch (Versand, Rundreise-Test, Rücklauf) | 13–15 im Rücklauf |

Was das Beispiel zeigt:

- **Mengen zuordnen:** 3 von 11 Positionen der Positionsliste bekommen ihre Menge (Linoleum, Teppich, Sockelleiste Holz — vom Planer zugeordnet, nach OZ von 09). Vorbereitende Arbeiten, Sauberlaufzone, Hohlkehle, Schutz und Stundenlohn bleiben ohne Menge und werden gemeldet; gerechnete Mengen anderer Gewerke (Estrich, Fliesen …) werden als Befund gemeldet, nicht angehängt.
- **Türen:** die 41 Türen ergeben 6 Positionen, je Profil eine, Stückzahl nach Türen; jede Menge nennt ihre Türen (T-0.01-1 …), wie im Modell.
- **Preise:** beide Teil-LVs aus der Preisliste 08; die Hohlkehle füllen die Kalkulationsansätze 06 (22 €/m). **Ohne Preis bleiben und werden gemeldet:** Sauberlaufzone, Anpassungsprofil Betonwerkstein/Linoleum, Stundenlohn Bodenleger und Helfer — nie 0, nie der Preis einer ähnlichen Zeile.

## Änderungen 01.10. → 14.10. (Dateien 01/03 und 04/05)

| Raum | Änderung |
|---|---|
| 0.12 Archiv | geteilt: 126 m² → 84 m² |
| 0.20 Fahrradraum | **neu** (42 m², aus Archiv) |
| 1.08 Teeküche | vergrößert: 31,5 m² → 52,5 m², 2 statt 1 Fenster |
| 1.09 Kopierraum | **entfällt** (in Teeküche aufgegangen) |
| 1.03 Großraumbüro | lichte Höhe ergänzt (2,75 m) |
| 2.11 Ruheraum | geteilt: 126 m² → 63 m² |
| 2.20 Eltern-Kind-Raum | **neu** (63 m², aus Ruheraum) |

Ergebnis Abgleich: 2 neu, 5 geändert, 1 entfallen, Rest unverändert. (5, weil Datei 03 auch den Tippfehler 0.05 korrigiert: 27,50 → 27,00 m².) Für einen Konflikt vorher in der Demo einen Wert ändern, der danach von der Quelle geändert wird, z. B. die Menge „Linoleum“ oder den Fliesenspiegel der Teeküche 1.OG. „Teppichboden“ eignet sich nicht: seine Menge ändert sich zwischen 01 und 03 nicht.

## Eingebaute Auffälligkeiten

| Wo | Was | Wer soll es finden |
|---|---|---|
| Raumliste 01, Raum 1.03 | lichte Höhe fehlt („LH noch offen“) | Import-Bericht Flächengewerke (Wandflächen nicht berechenbar) |
| Raumliste 01/03, Raum 2.09 | Wandbelag fehlt | Import-Bericht, Qualitätsprüfung |
| Raumliste 01, Raum 0.05 | NGF 27,50 m² statt 27,00 m² (Tippfehler) | Vergleich Raumliste ↔ IFC |
| IFC 04/05, Raum 0.06 | keine Basismengen (Qto_SpaceBaseQuantities fehlt) | IFC-Raumdaten: Mengen aus Geometrie oder Warnung |
| IFC 04/05, Raum 1.03 | Höhe fehlt in den Basismengen | IFC-Raumdaten |
| IFC 04/05, Raum 2.09 | WallCovering fehlt | IFC-Raumdaten |
| Fensterliste, F-1.03-5 | Uw-Wert fehlt (auch im IFC) | Listen → LV, Qualitätsprüfung |
| Fensterliste, F-2.01-1 | Brüstung 600 mm („Absturzsicherung prüfen“) | Listen → LV / Prüfung |
| Fensterliste | Pos. F-0.03-1 doppelt | Import-Bericht Listen → LV |
| Preisansätze | Betonwerksteinsockel ohne Preis | Preise: Position ohne EP |
| Fremd-LV X81 | leerer Langtext (0030), Menge 0 (0030), Einheit „Stk“ bei Fliesen (0040), doppelte OZ 0040, fehlende Menge (0060) | Qualitätsprüfung |

## IFC-Details

- Schema IFC4, Einheiten Meter.
- Räume: `IfcSpace.Name` = Raumnummer, `LongName` = Raumbezeichnung, zugeordnet zum Geschoss.
- Mengen: `Qto_SpaceBaseQuantities` mit `NetFloorArea`, `GrossFloorArea`, `NetPerimeter`, `Height`.
- Beläge: `Pset_SpaceCoveringRequirements` mit `FloorCovering`, `WallCovering`, `CeilingCovering`, `SkirtingBoard`.
- Fenster: `IfcWindow` mit `OverallWidth/OverallHeight`, `Pset_WindowCommon` (`Reference` = Typ, `ThermalTransmittance`).
- Türen: `IfcDoor` 1,01 × 2,135 m, auf der Flurseite der Räume.
- Geometrie vereinfacht: Räume als Quader, Außenwände ohne Öffnungen, keine Innenwände. Reicht für Ansicht und Mengen, nicht für Planung.
- Umlaute sind in IFC-Dateien kodiert (z. B. `\X2\00FC\X0\` für „ü“). Ein eigener Parser muss das dekodieren.
- Erstellt mit IfcOpenShell 0.9 und mit dessen Validator geprüft (keine Fehler). In Viewern (z. B. BIMvision, Bonsai, That Open) bitte einmal selbst öffnen.

## GAEB-Datei

Aufbau wie in den Prompts beschrieben, aber **nicht gegen das offizielle Schema validiert**. Für die Demo der Qualitätsprüfung gedacht, nicht als Referenz.

## Vorschlag Demo-Ablauf (ca. 7 Minuten)

1. App öffnen, Beispielprojekt **nicht** laden, sondern „Neues Projekt“.
2. Flächengewerke: `01_Raumliste…10-01.xlsx` hineinziehen → Kopfzeile wird erkannt, Spalten zugeordnet, Import-Bericht zeigt LH fehlt (1.03) und Wandbelag fehlt (2.09).
3. Regeln & Vorlagen, dann `06_Preisansaetze…xlsx` laden → Hinweis „Betonwerksteinsockel ohne Preis“.
4. LV erzeugen, Rechenweg einer Position zeigen, einen Wert entsperren und ändern.
5. Abgleich: `03_Raumliste…10-14.xlsx` hineinziehen → 2 neu, 5 geändert, 1 entfallen, Konflikt auflösen.
6. Graph-Ansicht: Quelle „Raumliste“ gegen „Räume aus IFC“ tauschen, `04_Lindenhof…10-01.ifc` hineinziehen → 3D-Ansicht, Raumbuch, Vergleich mit Raumliste findet 0.05 (27,50 ↔ 27,00 m²) und 0.06 ohne Mengen.
7. Listen → LV: `02_Fensterliste…xlsx` hineinziehen → Fenster-LV nach Typen, Hinweise zu Duplikat, Uw, Brüstung.
8. Qualitätsprüfung: eigenes LV prüfen, dann `07_Fremd-LV…X81` importieren und prüfen.
9. Export GAEB X82 mit Preisen, Protokoll zeigen.

## Neu erzeugen

Die Dateien 01–12 werden nicht in diesem Repository erzeugt: 01–07 kamen von außen, 08–12 hat ein
Skript einmal geschrieben (die Türliste 11 aus Modell 04 und Raumliste 01). Sie bleiben, wie sie
sind. Die Angebote 13–15 und die Tabelle 16 schreiben die Wege oben neu.
