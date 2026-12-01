# Feuerwache Nordtor (fiktiv) — Projektvorlage **ava-rueckimport**

Neubau einer (erfundenen) Feuer- und Rettungswache. Das Trockenbau-LV ist fertig,
geht als Lese-LV an den Bauherrn und kommt kommentiert zurück; danach geht es an die
Bieter, ein Angebot kommt als X84 zurück, der Auftrag als X86. Bauherr („Stadt
Nordtor, Amt für Feuerwehrbauten"), Bieter („Trockenbau Hanseklar GmbH"),
Personen und Preise sind frei erfunden; Planer ist „Büro Muster Architekten". Die weiteren
Bieter („Brandschutzbau Nord“, „Kaiser Innenausbau“, „Deckenbau Elbe“) sind ebenso erfunden.

**Gewerk:** Trockenbau, 4 Titel, 15 Positionen, LV-Summe 174.108,51 € netto.

| Datei | Wofür |
|---|---|
| `01_LV_Trockenbau_Nordtor.X83` | das ausgegebene LV in der Form, die `packages/gaeb` exportiert (flache Texte, Los 1) |
| `02_Angebot_Hanseklar_Trockenbau_Nordtor.X84` | Angebot: alle Positionen mit `UP`/`IT`; **01.0030 Menge geändert** (412,50 → 398,00 m²); **02.0020 mit Bieterhinweis** im Langtext → **AVA-Rückimport**: Preise übernehmen, Mengen-/Textänderung als Abweichung melden |
| `03_Auftrag_Trockenbau_Nordtor.X86` | Auftrag: Mengen wieder wie ausgeschrieben, Preise aus dem Angebot, **03.0020 nachverhandelt** (79,00 → 74,50 €), Bieterhinweis entfällt |
| `04_Lese-LV_Trockenbau_Nordtor.pdf` | Lese-LV, 3 Seiten (Deckblatt ohne Vergabenummer, dann Positionen ohne Preise) |
| `05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf` | dieselbe Datei mit **8 echten Textanmerkungen** (`/Annots`, `/Subtype /Text`, `/Contents`, `/T`, `/M`), unkomprimiert, von Hand geschrieben → **Lese-LV-Runde** |
| `06_Kommentare_Lese-LV_Nordtor.csv` | dieselben 8 Kommentare als Export einer Anmerkungsliste: `OZ;Seite;Kommentar;Verfasser;Datum`, UTF-8 mit BOM; ein Kommentar ohne OZ (Deckblatt) |
| `07_Offene-Punkte_Antworten_Nordtor.xlsx` | Antworten des Büros: `Nr, OZ, Kommentar, Verfasser, Antwort, Status`; Nr. 6 ist **offen** (keine Antwort) → **Offene Punkte** |
| `09_Angebot_Brandschutzbau-Nord_Trockenbau_Nordtor.X84` | zweites Angebot (0063), aus 02 abgeleitet, Preise 6–10 % niedriger, **01.0030 ohne Preis** → im Preisspiegel rote Warnung „Preis fehlt“, nicht gereiht; die Rangprüfung mit Ersatzpreisen zeigt, ob es sonst vorn läge |
| `10_Angebot_Kaiser-Innenausbau_Trockenbau_Nordtor.X84` | drittes Angebot, Preise 4–12 % höher |
| `11_Angebot_Deckenbau-Elbe_Trockenbau_Nordtor.X84` | viertes Angebot, Preise −1 bis +5 %; die Demo trägt **3 % Nachlass von Hand** ein → Wertungssumme nach Nachlass in der Rangfolge |
| `12_Aufmass_Trockenbau_Nordtor_CP850.d11` | **erfundenes** Aufmaß (REB-VB 23.003, Satzarten 00 und 11, FN 91) mit Umlauten in den Erläuterungen („Flur Süd“, „Büro Öst“), mit LV-Studios eigenem DA11-Schreiber erzeugt und in **DOS-Codepage 850** gespeichert (0063) → Abrechnung: Aufmaß lesen, Zeichensatz wird erkannt und gemeldet. Prüft, dass LV-Studio mit sich selbst übereinstimmt — nicht, was eine echte AVA schreibt |
| `13_Angebot_Innenausbau-Wedel_umnummeriert_Nordtor.X84` | **erfundenes** Angebot (Innenausbau Wedel GmbH, fiktiv), dessen AVA Titel 02 ab 02.0020 um eine Nummer verschoben hat und den Kurztext von 03.0020 umgeschrieben hat (0064) → Rückimport oder Preisspiegel: drei Positionen werden über den Kurztext gefunden, eine unter gleicher OZ als „bitte prüfen“ — alle vier nur als Vorschlag, bis sie bestätigt sind. Nicht in der Demo-Kette |
| `08_LV_aus_AVA_bearbeitet.X83` | **fiktives** X83 „zurück aus der AVA“ (Entscheidung 0048), aus 01 mit dem eigenen Leser und Exporter erzeugt (`nordtorAvaBearbeitetXml()` in `packages/ava-austausch/src/testhilfe.ts`, Goldtest): neuer Titel 05 mit neuer Position 05.0010, neue Ausführungsbeschreibung 01.0005 (ohne Menge/Einheit), 01.0060 → 01.0070 umnummeriert, Langtext 02.0020 geändert, 01.0040 Menge 74,2 → 81,6 m², 02.0030 gelöscht → **Drei-Wege-Abgleich**; unvalidiertes GAEB, kein Export einer echten AVA |

## X84 und X86 sind ungeprüfte Testdateien

Für die Austauschphasen 84 und 86 ist der Aufbau dieser Dateien an keiner echten AVA
geprüft (`docs/open-questions-gaeb.md`). Die Dateien haben denselben Aufbau wie X83/X82;
geändert sind nur `<DP>`, der Namensraum `DA84`/`DA86` und die Preise (`<UP>`, `<IT>`
wie bei X82). Ob eine echte AVA so schreibt, ist offen. LV-Studio liest beide mit dem
eigenen GAEB-Leser wie X82 (Phasenkennzeichen für den Leser auf 82 gesetzt), samt Preisen;
an Dateien aus AVA-Software ist der Leser noch nicht getestet — Ergebnis prüfen.

## 08 ist erfunden

`08_LV_aus_AVA_bearbeitet.X83` hat keine AVA gesehen: Es ist unser eigener Export des
von Hand geänderten LV 01. Der Konflikt bei 01.0040 entsteht erst, wenn die Menge auch in LV-Studio von
Hand geändert wird (der Test setzt 78 m²).

## Ausprobieren

Vorlage **ava-rueckimport** → 01 öffnen → Lese-LV-Runde: 05 (oder 06) einlesen,
Kommentare den OZ zuordnen, 07 als Antworten → 02 als Angebot zurückholen und
wählen, ob nur Preise oder auch Mengen/Texte übernommen werden → 03 als Auftrag.
