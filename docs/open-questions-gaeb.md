# Offene Fachfragen: GAEB und Aufmaß

Diese Fragen braucht eine Person mit der Norm, den GAEB-Unterlagen oder einem AVA-Programm. Nicht
aus dem Gedächtnis beantworten und den Exporter nicht nach einer Vermutung ändern: nur gegen das XSD
oder einen echten Import, mit Golden-Test. Was schon geprüft ist, steht in
[was-geprueft-ist.md](was-geprueft-ist.md). Neue Fragen bitte als Issue „Fachfrage“.

## AVA-Programme

- Lesen andere AVA-Programme die Dateien so, wie sie gemeint sind? Geprüft ist eines.
- Welche Kennung gibt ein Bieter im Rücklauf (X84) für den Bezug auf das versandte LV (X83) zurück,
  und behalten AVA-Programme `Description/@ID`?
- Erwarten einzelne AVA-Programme einen anderen Zeichensatz als UTF-8?
- Welcher freie GAEB-Viewer eignet sich für eine Selbstprüfung?

## Inhalt der GAEB-Datei

- **Position ohne Menge:** sie geht ohne `<Qty>` hinaus. Das ist XSD-gültig, die
  Fachdokumentation erlaubt das Weglassen aber nur mit `QtyTBD` oder `LumpSumItem`. Welcher Weg ist
  richtig?
- **Positionsarten** (Bedarf, Grund/Wahl, Stundenlohn, Hinweistext, Ausführungsbeschreibung) werden
  noch nicht geschrieben und beim Import nicht gelesen.
- **Zulage:** keine Positionsart in GAEB; wie wird der Bezug auf die Grundposition dargestellt?
- **Projektangaben:** für Leistungsbereich und aufstellendes Büro gibt es kein eigenes Element. Heute
  trägt die Datei nur den Namen des Vorhabens.
- **Geschätzte Mengen:** muss ein öffentliches LV sie kennzeichnen, und wo?
- **Kurztextlänge:** DA XML kennt keine Höchstlänge. Kürzen AVA-Programme lange Kurztexte?
- **Normverweis im Langtext:** gibt es eine Vorgabe?
- **Raumnummern:** als Zeile im Langtext oder als Mengensplit?
- **Mengeneinheiten:** die empfohlene Liste liegt nicht vor.
- **Skonto** im Angebot: netto oder brutto?
- **Lizenz** der XSD-Dateien und der STLB-Bau-Kennungen.
- **GAEB 90, GAEB 2000 und ÖNORM:** werden erkannt, nicht gelesen; die Satzbeschreibungen liegen
  nicht vor.

## Aufmaß (ATV/VOB, keine GAEB-Fragen)

- **Einbauten** (Bodeneinlauf, Revisionsklappe): ab welcher Größe wird ihre Fläche je Gewerk
  abgezogen, und zählt die Einzelfläche oder die Summe je Raum? Die Regelwerte sind leer und werden
  nicht angewendet.
- **Öffnungen beim Maler:** welches Maß gilt (lichte Maße, Rohbaumaß, Zargenaußenmaß)? Heute die
  lichten Maße der Türliste.
- **Leibungen:** ob und ab welcher Tiefe sie hinzugerechnet werden; die Regel ist leer.
- **Zargenart:** bedeckt eine Umfassungszarge die Leibung?
- **Putz und Fliesen:** sollen sie die Türliste vor dem Raumbuch nehmen wie der Maler?
- **Bodenaussparungen:** die Regeln `screedMinOpening` und `floorMinOpening` werden nicht
  angewendet, weil die Raumliste keine Aussparungen führt.
