# Beispieldateien

Alle Dateien in diesem Ordner sind **frei erfunden**. Kein Gebäude, kein Raum,
keine Tür, kein Bauherr und kein Regelwert stammt aus einem echten Projekt. Die
Regelwerte sind Platzhalter und **nicht normativ**.

## Acht Demoprojekte

Das planende Büro ist überall das erfundene „Büro Muster Architekten". Jeder
Unterordner hat eine `LIESMICH.md` mit Geschichte, Gewerken, eingebauten Fehlern
und einem Vorschlag zum Ausprobieren. Entscheidung 0020 in [docs/ENTSCHEIDUNGEN.md](../docs/ENTSCHEIDUNGEN.md).

| Projekt | Ordner | Projektvorlage | In einem Satz |
|---|---|---|---|
| **Kita Lerchenbühl** | `kita-lerchenbuehl/` | 2d | „Beispiel laden“ in der Beta: Raumliste, Türliste und Grundriss an IN geladen, über „Liste“, „Flächengewerke“ und „Listen → LV“ zum LV und „LV ausgeben“; das gedruckte LV liegt in der Ablage |
| **Realschule Am Kiebitzhang** | `realschule-kiebitzhang/` | 2d | in der Beta neben Kita Lerchenbühl: eine Vergabeeinheit Bodenbelagsarbeiten mit Linoleum, Kautschuk und Teppich, 51 Räume, 52 Türen, acht Treppenläufe; Flächen über „Flächengewerke“ mit dem Gewerk als Eigenschaft, Vorarbeiten, Sockel, Fugen, Treppen und Pflege über „Listen → Positionen“ mit Zulagen; erzeugt mit `npx vite-node beispiele/_kiebitzhang_erzeugen.ts` |
| **Bürohaus Lindenhof** | `lindenhof/` (Satz 01–07) und die älteren Dateien hier | 2d (+ IFC) | Durchgangsdemo: Raumliste, Folgestand, Fensterliste, IFC, Preise, Fremd-LV |
| **Kita Sonnenhof** | hier (`*Sonnenhof*`) | 2d | Test-Fixtures: 117 Räume, jede Raumliste mit genau einer Unordnung, Türen, Einbauten, Regelsatz |
| **Kulturspeicher Kranhafen** | `kulturspeicher-kranhafen/` | bim | Getreidespeicher wird Bibliothek: IFC mit Prüffehlern, Folgemodell, Raumbuch mit 3 Abweichungen, IDS, Kosten, Termine |
| **Grundschule Am Weidengrund** | `grundschule-weidengrund/` | 2d | öffentlicher Auftraggeber über dem EU-Schwellenwert: 78 Räume, 82 Türen, 15 Lose, 80/20-Kontingent, Rohbau 3 Wochen später |
| **Atelierhaus Alte Glashütte** | `atelierhaus-glashuette/` | vorlagen | Eigenes Standard-LV Maler (X81), Fremd-LV (X81) mit OZ-Lücke und Doppel-OZ, erfundene Herstellertexte, Leitfabrikate, Vorbemerkungen mit Platzhaltern |
| **Feuerwache Nordtor** | `feuerwache-nordtor/` | ava-rueckimport | Trockenbau X83 → Angebot X84 → Auftrag X86 (ungeprüfte Testdateien), Lese-LV als PDF mit echten Anmerkungen, Kommentarliste, offene Punkte |

Die Projekte Kranhafen, Weidengrund, Glashütte und Nordtor erzeugt `python beispiele/_generator_v3/alle.py`
(Python 3, nur `openpyxl`; IFC, GAEB, IDS und PDF werden als Text von Hand
geschrieben). Alle Dateien sind **byte-genau reproduzierbar**, auch die XLSX
(feste Zeitstempel im ZIP und in `docProps/core.xml`).

Die Dateien direkt in diesem Ordner gehören zu Lindenhof (alt) und Sonnenhof; die Abschnitte unten beschreiben sie.

## Neu erzeugen

| Skript | Erzeugt | Aufruf (im Projektordner) |
|---|---|---|
| `_erzeugen.py` | Raumlisten Lindenhof | `python beispiele/_erzeugen.py` |
| `_erzeugen_v2.py` | alle Sonnenhof-Dateien | `python beispiele/_erzeugen_v2.py` |
| `_pdf_erzeugen.ts` | `LV_Lindenhof_*.pdf` | `npx vite-node beispiele/_pdf_erzeugen.ts` |
| `_vorlage_erzeugen.ts` | `Aufmassvorlage_Lindenhof*` | `npx vite-node beispiele/_vorlage_erzeugen.ts` |
| `packages/drehscheibe/src/test-data/printed-lv.ts` | `LV_Kita_Lerchenbuehl_gedruckt.pdf` | `DREHSCHEIBE_FIXTURE_SCHREIBEN=1 npx vitest run packages/drehscheibe/src/test-data` |
| `_lerchenbuehl_erzeugen.ts` | `kita-lerchenbuehl/` (Raumliste, Türliste, Grundriss EG, gedrucktes LV kopiert) | `npx vite-node beispiele/_lerchenbuehl_erzeugen.ts` |
| `_generator_v3/alle.py` | Kranhafen, Weidengrund, Glashütte, Nordtor | `python beispiele/_generator_v3/alle.py` |
| `packages/plaene/src/example-plan/example.ts` | `pdf-werkzeug/` (Beispiel des PDF-Werkzeugs: Grundriss EG 1:50 mit Detail 1:20, Markierungsdatei, Werkzeugsatz) | `PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/example-plan/example.test.ts` |

Der Satz `lindenhof/` wird nicht erzeugt: die Dateien 01–07 kamen von außen, 08–12 hat ein Skript
einmal geschrieben, und sie bleiben, wie sie sind. Woher 13–16 kommen, sagt `lindenhof/LIESMICH.md`.

Die Python-Skripte brauchen `openpyxl` (ein echter Tabellen-Schreiber, damit
der Import nicht nur gegen selbst geschriebene Dateien getestet wird). Die
CSV-, TXT-, JSON- und IFC-Dateien sind byte-genau reproduzierbar; die XLSX-Dateien
tragen ein Erstellungsdatum von openpyxl und ändern sich deshalb bei jedem Lauf
geringfügig, ohne dass sich der Inhalt ändert.

Die Raummaße im Sonnenhof sind Rechtecke (Breite × Tiefe). Fläche und Umfang
lassen sich daher für jeden Raum von Hand nachrechnen — die Tests in
`packages/tests/src/demo-files*.test.ts` tun genau das für einzelne Räume.

## Kita Sonnenhof — Raumlisten

Jede Variante trägt **genau eine** Art von Unordnung, damit ein Fehler auf eine
Ursache zeigt. Gelesen werden alle vom Block **Raumliste** (`packages/import`:
`readCsv`/`readXlsx` → `detect` → `toTable`, dann `parseRooms` in
`modules/flaechen`), Positionen erzeugt der Block **Flächengewerke**.

| Datei | Was sie zeigt | Ergebnis heute |
|---|---|---|
| `Raumliste_Sonnenhof.csv` | Referenz: UTF-8 mit BOM, Semikolon, deutsche Köpfe. 117 Räume; 0.T1 und 2.10 ohne lichte Höhe | 13 Positionen, Estrich 2.137,55 m²; die zwei Räume werden bei Putz/Anstrich Wand mit Grund übersprungen |
| `Raumliste_Sonnenhof.xlsx` | dieselbe Liste als Arbeitsmappe mit echten Zahlenzellen | identisches LV |
| `Raumliste_Sonnenhof_englisch.xlsx` | englische Köpfe (`Room Number`, `Net Area [m2]`, `Clear Height [m]` …) | identisches LV; `Net Area` nur Teiltreffer → „mittel", zur Prüfung |
| `Raumliste_Sonnenhof_englisch_punkt.csv` | englischer Export: Komma als Trennzeichen, **Punkt als Dezimalzeichen** (`46.80`) | **Fehler**: 46.80 wird als 4680 gelesen; der Mengencheck meldet >100 Auffälligkeiten |
| `Raumliste_Sonnenhof_einheiten.csv` | Einheiten in den Zellen (`46,80 m²`, `3,00 m`); eine Fläche `ca. 13,02 m²`; eine Öffnung `F 2,16 m² ×2` | Einheiten werden gelesen; „ca." ergibt „Bodenfläche fehlt" (übersprungen, nicht 0); die Öffnung mit Einheit fällt **ohne Warnung** weg |
| `Raumliste_Sonnenhof_kopfblock.csv` / `.xlsx` | Kopfblock (Titel, Bauherr, Planstand, Leerzeile) über der Tabelle, abgekürzte Köpfe (`Nr.`, `NRF`, `LRH`, `T/F`), **Summenzeile** darunter | Kopfzeile 6 wird gefunden; die Summenzeile wird als Raum „Summe NRF" gelesen und verdoppelt den Estrich |
| `Raumliste_Sonnenhof_verbundene_zellen.xlsx` | zweizeiliger Kopf (oben verbundene Blöcke „Maße", „Oberflächen"), verbundene Zellen in Geschoss- und Bemerkungsspalte | Kopf und Mengen richtig; verbundene Zellen kommen nur im ersten Raum an (Geschoss/Bemerkung sonst leer, nie erfunden) |
| `Raumliste_Sonnenhof_hoehe_fehlt.csv` | lichte Höhe leer, `s. Schnitt`, `variabel`, `?` und `0,00` | die ersten vier: Warnung je Raum, Wandflächen übersprungen; `0,00` ergibt **stillschweigend 0 m²** Anstrich |
| `Raumliste_Sonnenhof_doppelt.csv` | doppelte Raumnummern 0.24 und 1.10 | beide Räume bleiben, der zweite als `0.24-2`, Warnung mit beiden Zeilen |
| `Raumliste_Sonnenhof_spalte_umbenannt.csv` | eine Spalte umbenannt: `NRF [m²]` → `NGF netto [m²]` | Erkennung meldet „Bodenfläche fehlt"; ein gespeichertes Profil passt noch und lässt die Spalte offen; nach Zuordnung von Hand identisches LV |
| `Raumliste_Sonnenhof_windows1252.csv` | Windows-1252-Kodierung | erkannt und benannt, identisches LV |
| `Raumliste_Sonnenhof_Stand2.csv` | **Folgestand** für die Quell-Aktualisierung: 0.21 und 1.04 größer, 0.60 neu, 2.09 entfallen | 1 neu, 1 entfernt, 2 geändert; ein Konflikt, wo ein manueller Wert auf einen geänderten Quellwert trifft |

## Kita Sonnenhof — weitere Listen und Dateien

| Datei | Block | Was sie zeigt |
|---|---|---|
| `Tuerliste_Sonnenhof_EG.csv` | Türliste (`parseDoors`/`reconcileDoors` in `modules/flaechen`); auch Listen → LV | 52 Türen im EG mit „von Raum"/„nach Raum", Breiten in **m**. Absichtlich: Fenstertüren mit nur einer bekannten Seite, eine Tür ohne Breite (T0.54), eine doppelte Nummer (T0.18), eine Tür in einen unbekannten Raum (T0.92 → 0.99), Flur 0.10 mit einer Tür mehr als im Raumbuch. Die Spalte „Fabrikat" mit dem **erfundenen** Hersteller „Musterwerk" steht nur da, um die produktneutrale Regel zu zeigen: der Name darf in keinen Positionstext gelangen |
| `Tuerliste_Sonnenhof_EG_mm.csv` | Türliste | dieselben Türen mit Breiten in **mm** (`Breite [mm]`). Zeigt einen Fehler: die Einheit im Kopf wird ignoriert, Sockelleisten werden negativ |
| `Grundriss_Sonnenhof_EG_Verwaltung_1-50.pdf` | Vektor-Grundriss wie ein CAD-Export (Generator `packages/plaene/src/testdaten/sonnenhof.ts`) | Räume 0.03–0.06 und Türen T0.03–T0.06 wie in Raum- und Türliste. **Fenster nur hier**: Maßkette mit Breite über / Höhe unter der Maßlinie, Millimeter hochgestellt als eigener Textlauf (`1,26`+`5`), `BRH 90`, Fensternummern `F 0.21`–`F 0.26` mit Leerzeichen vor der Fassade (die mitgelieferte Regel liest sie nicht). F 0.26 ist 1,01 × 1,80 = 1,82 m², die Raumliste sagt für 0.06 zweimal 2,16 — zwei Dokumente widersprechen sich. Bodentanks (6) und Steckdosen (9) als Blöcke mit Legende; das Legendensymbol wird heute als „ohne Raum" mitgezählt |
| `Grundriss_Sonnenhof_EG_1-50_Werkplan.pdf` | Werkplan (LPH 5) des ganzen EG auf 1600 × 900 mm, wie ein CAD-Export (Generator `packages/plaene/src/testdaten/sonnenhof-eg.ts`) | Alle 44 EG-Räume mit genau ihrer Fläche und ihrem Umfang aus der Raumliste, Schraffuren (KS, Stahlbeton, WDVS), Achsen 1–6 / A–D, vier Außenmaßketten je Seite, Raumstempel mit Höhenkoten, Türen mit Rohbaumaß, Fenster `F 0.01` … mit `BRH`, Treppe `20 STG 17,5/28`, Schächte, Bodenabläufe, Sanitär, Einbauten, Schnitte A–A/B–B, Legende mit Wandtypen und Bodenaufbauten, Index- und Plankopf. **Absichtliche Widersprüche:** Raum 0.20 Flur Verwaltung nur im Plan (Index B), daher T0.04–T0.06, T0.09, T0.10, T0.19 vom Flur statt von 0.02; T0.18 nur zu 0.17; T0.92 (zu 0.99) fehlt; T0.54 hat im Plan eine Breite, in der Türliste nicht; F 0.06 ist 1,01 × 1,80 statt 2,16 m²; 0.T1 „LRH s. Schnitt“. Der heutige Leser liest die Stempel, ordnet sie aber nicht zu, weil sie in verschachtelten Umrissen liegen (Blattrand, Wandumrisse) — das hält der Test fest |
| `Einbauten_Sonnenhof_EG.csv` | Einbauten (`parseFixtures`) | Bodeneinläufe, Bodenrinne (0,36 m²), Revisionsklappen, Lüftungsgitter in der Wand. Absichtlich: Bauteil „Brüstung" (nicht zuordenbar), Zeile ohne Raum, Raum 0.99 unbekannt, Anzahl leer (= 1), „Unterdecke"/„Fußboden" als Schreibweisen |
| `Wandliste_Sonnenhof_Rohbau.csv` | Mengenfächer (`packages/mengenfaecher`) | 22 Wände, Dicke nur in der Bezeichnung: `STB-Wand 30`, `STB-Wand 25`, `KS-Wand 17,5`, `KS-Wand 24`, `STB-Wand d=20 cm`, `Leichtbauwand Typ 3` (wird als 3 cm **gelesen** — ein Vorschlag, den der Planer korrigiert), `Attika` (keine Dicke → keine Menge). Schalung fehlt bei Mauerwerk und W-U08 (fehlt, nicht 0), Wandfläche fehlt bei W-O04 |
| `KG-Regeln_Beispiel_bauablauf-4d.kgregeln.json` | Kostengruppen-Regeln je Bauteil (`kgRegelnLesen` in `packages/kosten`, 0054) | Format `lvstudio-kg-regeln/1`, als **Beispiel** gekennzeichnet: die Tabelle aus Bauablauf-Studio (47 Regeln — Rohbau, Hülle, Ausbau, TGA), soweit sie sich über Klasse, Bauteiltyp, außen/innen und tragend sagen lässt; dazu 31 Prüffälle. Stichworte und Rohrsysteme sind nicht abgebildet (`docs/bauablauf-4d-anschluss.md`) |
| `Eigener-Regelsatz_Sonnenhof.json` | Eigene Regeln (`parseRuleSet`/`applyRuleSet` in `packages/core`) | Format `gbn-regelsatz/1`: nur Zahlen und Fundstellen, keine Normtexte. Vom Absender bestätigte Werte (Bestätigung reist nicht mit), ein bewusst leerer Wert, ein Wert mit **anderer Einheit** (wird nicht übernommen), ein unbekannter Schlüssel. Quelle `eigene`, keine erfundene Klausel oder Ausgabe |
| `Bauteilvorgaben_Sonnenhof_Tragwerk.txt` | Bauteilvorgaben (`readDocument`, `matchDesignations`) | Vorgaben je Bezeichnung in nummerierten Abschnitten, dazwischen Prosa, die bewusst **nicht** gelesen wird. Für den Katalog selbst gibt es noch kein Dateiformat; der Test baut ihn aus den gelesenen Abschnitten |
| `Modell_Sonnenhof_Ausschnitt.ifc` | BIM / IFC-Raumdaten (`extractRoomData`, `mapSpacesToRooms`) | von Hand geschriebenes IFC4 in **Metern** (das Lindenhof-Modell ist in mm): fünf Räume auf zwei Geschossen, ein Raum nur mit Umriss (Fläche aus Geometrie, so gekennzeichnet), Türen mit zwei Raumbegrenzungen, eine Tür mit nur einer (Gegenseite unbekannt), Außenfenster |

## Bürohaus Lindenhof

| Datei | Was sie zeigt |
|---|---|
| `Raumliste_Lindenhof.csv` / `.xlsx` | Referenz-Raumliste (Treppenhaus ohne Höhe, Raumnummer 2.07 doppelt) |
| `Raumliste_Lindenhof_komma_utf8.csv` | Komma als Trennzeichen, UTF-8 ohne BOM |
| `Raumliste_Lindenhof_windows1252.csv` | Windows-1252 |
| `Raumliste_Lindenhof_mit_vorspann.csv` / `.xlsx` | Vorspann über der Tabelle, abgekürzte Köpfe |
| `Raumliste_Lindenhof_englisch.xlsx` | englische Köpfe |
| `Aufmassvorlage_Lindenhof*.csv/.md/.txt` | eigene Messliste mit Markierungszeile (Baustein Messliste) |
| `Elementliste_*.csv` | Listen aus dem IFC-Demo (Türen, Räume) |
| `Mengenfaecher_Wandliste.csv` | Ergebnis des Mengenfächers auf der Demo-Wandliste |
| `LV_Lindenhof_*.pdf`, `LV_mit_Deckblatt.pdf` | gedrucktes LV, blanko und bepreist |
| `LV_Kita_Lerchenbuehl_gedruckt.pdf` | gedrucktes LV wie aus einem fremden Programm (Kita Lerchenbühl, Atelier Wendrich: erfunden), für den Baustein **LV aus PDF lesen**: 7 Positionen in 2 Titeln; Kopf- und Fußzeile auf beiden Seiten entfernt; die Hinweiszeile über Titel 01 (Zeile 4) wird nicht übernommen; GP von 01.0040 weicht von Menge × EP ab (gemeldet, nicht korrigiert); 02.0030 ohne Menge (leere Zelle) |
| `Grundriss_EG.svg` | Grundriss aus dem IFC-Demo |

## Was die Tests damit machen

`packages/tests/src/demo-files.test.ts` (Raumlisten, LV, Mengencheck, GAEB,
PDF, Quell-Aktualisierung) und `packages/tests/src/demo-files-lists.test.ts`
(Türen, Einbauten, Regelsatz, Mengenfächer, Bauteilvorgaben, Listen → LV,
IFC). Was geprüft ist: `docs/was-geprueft-ist.md`.
