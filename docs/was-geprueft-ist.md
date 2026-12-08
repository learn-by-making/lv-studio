# Was geprüft ist

Stand 0.2.0.

## Mengen

Das erfundene Demo-Projekt Kita Sonnenhof in `beispiele/` läuft in
`packages/tests/src/demo-files.test.ts` und `demo-files-lists.test.ts` durch die echte Engine:
lesen, Spalten erkennen, Räume lesen, Vorschläge ins LV übernehmen, prüfen, als GAEB schreiben und
wieder einlesen. Die Sollwerte sind **von Hand gerechnet** (jeder Raum ein Rechteck, Summen je
Belag unabhängig gebildet), nicht aus der Engine abgeschrieben.

Abgedeckt: Raumliste mit 117 Räumen und ihre Varianten (XLSX, englische Kopfzeilen, Windows-1252,
Einheiten in Zellen, Kopfblock, Summenzeile, verbundene Zellen, fehlende Höhen, doppelte
Raumnummern), Mengencheck, Aktualisierung der Quelle mit Handwerten und Konflikt, Türliste,
Einbauten, Regelsatz, Mengenfächer, Bauteilvorgaben, Listen → LV, ein IFC-Ausschnitt, GAEB und PDF.

Grenzen:

- `ca. 13,02 m²` ist keine Zahl; der Raum wird mit Grund übersprungen.
- Verbundene Zellen in XLSX kommen nur in der ersten Zeile an.
- Mengen werden je Zeile auf cm gerundet.
- Nicht geprüft: die fachliche Richtigkeit der Abzugsregeln (geprüft ist, dass die Engine die
  vorbelegten Regeln richtig anwendet), echte Exporte aus Autorensystemen, XLSX mit Formeln oder
  mehreren Blättern, Inhalt und Umbruch des PDF.

## GAEB

- LV-Studio schreibt GAEB DA XML 3.3 (X81, X82, X83). Die Dateien sind gegen das offizielle XSD
  3.3 geprüft und gültig, ebenso in der Form 3.2 gegen das XSD 3.2.
- Die XSD-Dateien liegen nicht im Repository. Wer prüfen will, entpackt die GAEB-ZIPs in einen
  eigenen Ordner (ein Unterordner je ZIP) und startet
  `GAEB_XSD_DIR=<ordner> npx vitest run packages/app-state/src/gaeb-files.test.ts packages/app-state/src/ava-round-trip.test.ts`
  oder für einzelne Dateien `python scripts/gaeb-xsd-pruefen.py <ordner> "<dateien>"` (Python 3
  mit lxml).
- In einem AVA-Programm werden X81–X83 ohne Fehler eingelesen. Andere AVA-Programme sind nicht
  geprüft.
- Der Rückweg: aus der AVA exportierte LVs mit Preisen (X82, X84) liest LV-Studio wieder ein und
  ordnet die Positionen über die OZ zu.
- Eine fehlende Menge geht ohne `<Qty>` hinaus, nie als 0; die App warnt vorher.
- Ein LV aus „LV aus PDF lesen“ mit einer Position ohne Menge und Einheit geht mit leerer Einheit
  hinaus. Geprüft ist es gegen die Strukturprüfung der App, nicht gegen das XSD.

Offene Fachfragen stehen in [open-questions-gaeb.md](open-questions-gaeb.md).
