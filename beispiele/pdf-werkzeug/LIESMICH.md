# Beispiel für das PDF-Werkzeug (erfunden)

„Familienzentrum Am Kiesweg“, **Grundriss Erdgeschoss, Ausführungsplanung (Leistungsphase 5), Maßstab 1:50**,
mit **Detail A** (Schnitt durch die Schwelle des Haupteingangs) **1:20** auf einem Blatt **A2 quer
(594 × 420 mm)**. Gebäude, Bauherr („Gemeinde Beispielstadt“), Büro („Beispiel + Partner Architekten“),
Kürzel und Zahlen sind erfunden. Das Beispiel zeigt alle Mengen-Werkzeuge des PDF-Werkzeugs; die
Anleitung dazu ist [docs/pdf-werkzeug-anleitung.md](../../docs/pdf-werkzeug-anleitung.md).

- `Grundriss_EG_Messbeispiel.pdf`: der Plan als Vektor-PDF.
- `Grundriss_EG_Messbeispiel.markierungen.json`: die Markierungsdatei dazu (Fassung 4).
- `Ausbau EG.werkzeuge.json`: der Werkzeugsatz mit den zwei Werkzeugen des Beispiels.

**Ausprobieren:** im PDF-Werkzeug (`pdf-werkzeug.html`) „Beispiel öffnen“ (auf der leeren Seite oder im
Menü ☰): Der Plan öffnet sich mit seinen Markierungen, und der Werkzeugsatz liegt im Werkzeugkasten. Von
Hand geht es auch: die PDF öffnen, „Markierungen laden …“ und die Markierungsdatei wählen, im
Werkzeugkasten „Satz laden …“ und die Werkzeugdatei.

## Was der Plan zeigt

Sieben Räume, im Uhrzeigersinn vom Eingang nummeriert; Flächen und Umfänge aus den lichten Rohbaumaßen,
lichte Raumhöhe 2,75 m:

| Raum | A | U | Belag |
|---|---|---|---|
| 0.01 Windfang | 5,05 m² | 9,04 m | Sauberlaufmatte |
| 0.02 Flur (mit Treppe ins OG, 18 Stg 17,2/28,0) | 20,30 m² | 21,79 m | Linoleum |
| 0.03 Büro | 15,08 m² | 16,04 m | Linoleum |
| 0.04 Gruppenraum (ohne Schacht, Stütze übermessen) | 28,06 m² | 22,29 m | Linoleum |
| 0.05 Küche | 18,09 m² | 17,04 m | Fliesen |
| 0.06 WC | 6,30 m² | 10,04 m | Fliesen |
| 0.07 Abstellraum | 9,44 m² | 12,54 m | Linoleum |

Außenwand 24 cm Mauerwerk mit 16 cm Wärmedämmverbundsystem, tragende Innenwände 24 cm, leichte
Trennwände 11,5 cm, der Schacht in Trockenbau 12,5 cm, eine Stahlbetonstütze 30/30 unter einem Unterzug.
Außen je Seite drei Maßketten (Öffnungen, Wände, Gesamtmaß), innen die lichten Maße; Öffnungen mit
Breite über und Höhe unter der Maßlinie, der halbe Zentimeter hochgestellt (88⁵, 2,13⁵). Achsen A–C und
1–3, Schnitt 1–1, Höhenkoten, Legende, Nordpfeil, Maßstabsleiste, Plankopf mit Indextabelle.

## Die Markierungen

Seite 1 im Maßstab 1:50 (bestätigt), der Ausschnitt „Detail A“ (der Rahmen des Details) im Maßstab 1:20.
Jeder Messpunkt liegt auf einer gezeichneten Ecke.

| Markierung | Wert | Was sie zeigt |
|---|---|---|
| Linoleum, 0.04 Gruppenraum | 28,06 m² | Fläche 28,61 m² mit zwei Abzügen: Schacht 0,55 m² „abziehen“, Stütze 0,09 m² „übermessen“; netto genau die Fläche im Raumstempel |
| Linoleum, 0.03 Büro | 15,08 m² | dasselbe Werkzeug und derselbe Betreff: „Summen“ zeigt 43,14 m² |
| Wandanstrich, 0.03 Büro | 13,78 m² | Länge 5,01 m an der Außenwand mit Höhe (Z) 2,75 m, „Zählt als“ Wandfläche; in der Liste unter „Ergebnis“ |
| Zementestrich, 0.03 Büro | 0,98 m³ | Fläche 15,08 m² mit Höhe (Z) 0,065 m (Estrichdicke wie im Detail), „Zählt als“ Volumen |
| Sockelleiste, 0.03 Büro | 16,04 m | Umfang, genau das U im Raumstempel |
| Türflügel T 0.06 | 1,01 m | Radius: Drehpunkt und Ende des Anschlagbogens; nicht summiert |
| Tisch rund, 0.04 | 1,20 m | Durchmesser aus drei Punkten auf dem Kreis; nicht summiert |
| Innentür | 6 St | Zählen mit dem Symbol ■, je Innentür eine Marke |
| Sauberlaufmatte im Detail A | 1,50 m | gemessen im Ausschnitt „Detail A“ mit eigenem Maßstab 1:20 |
| Sauberlaufmatte über die Grenze | ohne Wert | absichtlich vom Detail in den Grundriss gezogen: die Zeile sagt, warum |
| Legende | | füllt sich aus den Werkzeugen: Linoleum 43,14 m², Wandanstrich 13,78 m² |
| Wolke „Index a“ | | um den Schacht, mit einer Notiz zur Änderung |
| Stempel | | „geprüft“ mit Kürzel und Datum |

Eine eigene Spalte: „Belag“ (Auswahl, Linoleum). Eine LV-Position und einen Status haben die Markierungen
vorerst nicht.

Ein zweites Beispiel ohne Datei hier: „Beispiel mit Seiten“ öffnet einen erfundenen Plansatz mit sieben
verschiedenen Seiten (Deckblatt, Lageplan, zwei Grundrisse, Schnitt, Ansicht, Türliste), erzeugt von
`packages/plaene/src/example-plan/pages-example.ts`, zum Ausprobieren von „Seiten“: umsortieren, drehen,
löschen, herauslösen, teilen, benennen.

Die Werkzeuge: „Linoleum“ (blau, gestrichelt) und „Wandanstrich“ (rot, gepunktet).

Der Seitenname „A-5-GR-EG-001 Grundriss Erdgeschoss · Index a“, gelesen aus den drei Feldern des Plankopfs
(Plannummer, Planinhalt, Index), die in der Markierungsdatei stehen: im Fenster „Seiten“ zeigt „Seiten benennen …“
die Felder auf dem Plan, „Speichern als …“ schreibt den Namen als Lesezeichen in eine neue PDF.

Erzeugt von `packages/plaene/src/example-plan/` (`sheet.ts` zeichnet das Blatt, `example.ts` setzt die
Markierungen); der Test daneben prüft, dass die Dateien genau das sind, was der Generator schreibt, dass die
Maßketten aufgehen, dass die Raumstempel aus den Polygonen rechnen und dass jede Zeile ihren Wert hat. Neu
schreiben: `PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/example-plan/example.test.ts`.
