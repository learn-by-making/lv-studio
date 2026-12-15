# Was geprüft ist

Stand 0.2.1, Gliederung in GAEB und Identität: 10.12.2026 (GL.6, GL.7); Texte als `Remark`: 10.12.2026 (NE1b).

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
- Die Gliederung (GL.6, 10.12.2026): jede Ebene ein `BoQLevel`, kein `Lot`; `BoQCtgy` bis zur
  vierten Ebene; Texte neben Gliederungspunkten, am Anfang des LV und zwischen Positionen als
  `Remark`. Gegen das XSD 3.3 geprüft und gültig (drei Golden-Dateien für zwei Ebenen, vier Ebenen und
  Texte an allen drei Stellen, dazu X84 und X86 und alle Dateien der Beispiele), Golden-Test in
  `packages/tests/src/gaeb-gliederung.test.ts`. Der Leser liest dieselbe Form zurück (gleiche
  Gliederung, gleiche Texte in gleicher Folge, gleiche OZ; eine `Lot`-Ebene fremder Dateien wird
  Ebene 1). In einem AVA-Programm ist diese Form **noch nicht** eingelesen.
- Es gibt nur eine Art von Text (NE1b, 10.12.2026): jeder Text zwischen Positionen geht als `Remark`
  hinaus, auch der frühere Vortext, und kommt als Text zurück. X81, X82 und X83 mit sechs Texten sind
  gegen das XSD 3.3 geprüft und gültig (`packages/tests/src/gaeb-gliederung.test.ts`).
- Innerhalb von LV-Studio behält eine Position ihren Schlüssel, ihre Handwerte und ihre Quelle durch
  jede Verschiebung in der Gliederung (Gliederungspunkt darüber, Position über Ebenen,
  Gliederungspunkt unter einen anderen), eine neue Maske (Stellen, Schritte), einen Text, der
  zwischen Positionen wandert und zurück, und einen neuen Lauf (GL.7, `packages/app-state/src/identity.test.ts`,
  am Beispiel Lindenhof). In die GAEB-Datei geht der Schlüssel nicht; eine geschriebene und wieder
  gelesene X83 findet jede Position über ihre OZ (Rückimport).
- Ein LV aus „LV aus PDF lesen“ mit einer Position ohne Menge und Einheit geht mit leerer Einheit
  hinaus. Geprüft ist es gegen die Strukturprüfung der App, nicht gegen das XSD.

Offene Fachfragen stehen in [open-questions-gaeb.md](open-questions-gaeb.md).
