# PDF-Werkzeug: Anleitung

Das PDF-Werkzeug misst Mengen auf Plänen als PDF, kommentiert sie und ordnet ihre Seiten. Es läuft
als eine Datei im Browser, ohne Installation und ohne Netz. Dieselbe Oberfläche hat die Plan-Ansicht
PDF in LV-Studio.

- **`pdf-werkzeug.html`**: das Werkzeug.
- **`pdf-werkzeug-texterkennung.html`**: dasselbe, dazu liest es Text aus gescannten Seiten. Die
  Datei ist größer.

Zum Ausprobieren: **„Beispiel öffnen“** auf der leeren Seite. Die **Tipps** erklären beim ersten Mal
jeden Schritt; der Schalter „Tipps“ holt sie zurück.

## Vier Regeln

- **Ohne bestätigten Maßstab keine Menge.** Zuerst „Maßstab kalibrieren“, dann messen.
- **Fehlt etwas, bleibt der Wert leer, nie 0.** Die Zeile sagt, was fehlt.
- **Jeder Wert zeigt seinen Rechenweg** in Worten.
- **Ihre PDF wird nie überschrieben.** Alles, was das Werkzeug schreibt, ist eine neue Datei.

Das Werkzeug rechnet Geometrie, keine Abrechnungsregel: Ob etwas abgezogen oder übermessen wird,
entscheiden Sie.

## In fünf Schritten

1. **PDF öffnen.**
2. **Maßstab kalibrieren:** 1:n eingeben oder zwei Punkte mit bekannter Strecke anklicken.
3. **Messen:** ein Werkzeug unter „Messen“ wählen und auf dem Plan klicken.
4. **Prüfen:** Das Fenster „Markierungen“ zeigt jede Messung mit Wert und Rechenweg.
5. **Speichern:** „Markierungen speichern“ schreibt eine eigene Datei neben die PDF
   (`<Name>.markierungen.json`). „Markierungen laden …“ holt sie zurück.

## Messen

| Werkzeug | Ergebnis |
|---|---|
| Länge, Polylinie, Umfang | m |
| Fläche | m² |
| Zählen | Stück |
| Winkel, Radius, Durchmesser | Maße, sie werden nicht summiert |

- **Abzug:** eine Fläche wählen, „Abzug“ wählen und in der Fläche zeichnen. Je Abzug wählen Sie
  „abziehen“ oder „übermessen“.
- **Höhe:** Eine Länge mit Höhe ergibt eine Wandfläche, eine Fläche mit Höhe ein Volumen. Unter
  „Zählt als“ wählen Sie, welche Menge zählt.
- **Raum per Klick** (beim Werkzeug „Fläche“): ein Klick in einen Raum schlägt seine Fläche vor.
  Erst „Übernehmen“ macht daraus eine Messung.
- **Gleiche finden** (beim Werkzeug „Zählen“): ein Symbol einrahmen, und das Werkzeug schlägt alle
  gleichen Stellen vor. Gezählt wird nur, was Sie übernehmen.
- **Ausschnitt mit eigenem Maßstab:** für ein Detail 1:20 auf einem Blatt 1:50.
- **Werkzeugkasten:** eine fertig eingestellte Markierung „Als Werkzeug speichern“. Die nächste
  Markierung bekommt dann dieselben Vorgaben.

## Die Liste „Markierungen“

- **Eigene Spalten** mit „+ Text“ und „+ Zahl“; eine Formelspalte rechnet je Zeile, etwa
  `Wert × 1,05`.
- **Summen** nach Betreff, Raum, Ebene oder Seite. Summiert wird nur über gleiche Einheiten.
- **Ausgabe** als Excel und CSV.

## Weitergeben

- **„Als PDF mit Markierungen speichern“:** eine neue PDF, deren Markierungen andere PDF-Programme
  als Anmerkungen zeigen und bearbeiten können.
- **„fest eingebrannt“:** Die Markierungen werden Teil der Seite und sehen überall gleich aus. Ein
  Schutz ist das nicht.
- **„Bericht (PDF)“:** je Markierung ein Bildausschnitt mit Wert und Rechenweg, am Ende die Summen.
- **Kommentare anderer:** Anmerkungen aus einer PDF stehen als „aus der PDF · nur lesen“ in der
  Liste. „Übernehmen“ macht daraus eigene.

## Seiten

Im Fenster „Seiten“:

- **Drehen, löschen, umordnen, einfügen, zusammenführen, teilen.** „Speichern als …“ schreibt die
  neue PDF; die Markierungen gehen mit ihrer Seite.
- **„Seiten benennen …“:** die Felder für Plannummer, Titel und Index im Plankopf einmal aufziehen.
  Das Werkzeug liest sie auf allen Seiten und schreibt daraus Lesezeichen und eine Planliste (Excel).

## Planstände vergleichen

„Vergleichen“ legt eine zweite Seite über die offene. Was nur der alte Stand zeigt und was nur der
neue zeigt, steht in je einer Farbe. Das Werkzeug markiert keine Änderung von selbst.

## Texterkennung

Nur in `pdf-werkzeug-texterkennung.html`: Im Fenster „Seiten“ liest „Text erkennen“ den Text einer
gescannten Seite. Danach lässt er sich suchen, markieren und zitieren.

- Erkannter Text trägt überall „erkannt, nicht geprüft“. Unsichere Wörter können Sie korrigieren.
- Eine Zahl aus erkanntem Text wird nie von selbst ein Maßstab oder eine Menge.

## Grenzen

- **Genau gemessen wird auf einer Vektor-PDF.** Auf einem Scan rasten die Punkte nicht an Linien
  ein, und „Raum per Klick“ und „Gleiche finden“ finden dort nichts.
- **Eine Wandfläche aus einer Länge hat keine Abzüge** für Türen und Fenster.
- **Eine Markierung ist vorerst mit keiner LV-Position verknüpft.**
- **Die Texterkennung** liest Deutsch und kennt ×, ² und · nicht.
- **Verschlüsselte PDFs** lassen sich ansehen, aber nicht neu schreiben.
- In dieser Ausgabe ist das Schwärzen noch in Vorbereitung und im Werkzeug nicht wählbar.

## Das Beispiel

„Familienzentrum Am Kiesweg“ (erfunden): ein Grundriss 1:50 mit einem Detail 1:20. Die Dateien
liegen in `beispiele/pdf-werkzeug/`, was im Einzelnen zu sehen ist, steht dort in
[LIESMICH.md](../beispiele/pdf-werkzeug/LIESMICH.md).
