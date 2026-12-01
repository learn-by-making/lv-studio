# Grundschule Am Weidengrund (fiktiv) — Projektvorlage **2d**

Neubau einer dreizügigen Grundschule mit Mensa und Ganztag für einen (erfundenen)
öffentlichen Auftraggeber. Gearbeitet wird aus 2D-Listen, ohne Modell. Der
geschätzte Gesamtwert aller Lose liegt deutlich über dem EU-Schwellenwert für
Bauleistungen, also werden Lose europaweit vergeben — außer einem Kontingent
kleiner Lose. Planer ist „Büro Muster Architekten"; alle Zahlen sind erfunden.

**Gebäude:** 72 × 18 m, EG / 1.OG / 2.OG, 78 Räume (Klassen- und Gruppenräume,
Fachräume, Mensa, Ausgabeküche, Verwaltung, WC, Technik, Flure, zwei Treppenhäuser).

**Gewerke / Lose:** 01 Rohbau, 02 Dach, 03 Fenster, 04 Fassade, 05 Trockenbau,
06 Estrich, 07 Fliesen, 08 Bodenbelag, 09 Maler, 10 Tischler, 11 Schlosser,
12 HLS, 13 Elektro, 14 Aufzug, 15 Außenanlagen.

| Datei | Wofür |
|---|---|
| `01_Raumliste_Weidengrund.xlsx` | 78 Räume, Kopfzeile in Zeile 5, Beläge im Vokabular von `modules/flaechen` → **Flächengewerke** (13 Positionen). 0.01 Eingangshalle ohne lichte Höhe („s. Schnitt", Luftraum) |
| `02_Tuerliste_Weidengrund.xlsx` | 82 Türen mit von/nach Raum, Breite/Höhe in m, Feuer-, Rauch-, Schallschutz → **Türliste / Listen → LV**. Der Haupteingang ist eine Fassadenleistung („nach Raum" 0.01, „von" außen) |
| `03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx` | 15 Lose 03/2027–08/2028, Vorgänger als Ende-Anfang, widerspruchsfrei → **Termine / Vergabeterminplan** |
| `04_Bauzeitenplan_Weidengrund_Stand-2026-10-19.xlsx` | Fortschreibung: **Rohbau endet 3 Wochen später** (24.09. → 15.10.2027). Folgetermine bewusst nicht angepasst: Lose 02, 03, 12, 13 beginnen jetzt vor dem Ende ihres Vorgängers → **Terminplan-Aktualisierung / Nachziehen** |
| `05_Kostenberechnung_Lose_Weidengrund.xlsx` | Schätzung netto je Los, Summe **11.770.000 €** → **Vergabe: Schwellenwert, 80/20-Kontingent** |

## Die Vergabefrage

- Gesamtwert 11,77 Mio € netto, also über dem EU-Schwellenwert für Bauleistungen
  (bei Erstellung rund 5,5 Mio € — der aktuelle Wert ist **vom Planer einzutragen
  und zu prüfen**, er steht absichtlich in keiner Datei).
- Zehn Lose liegen unter 1 Mio € netto (02, 05–11, 14, 15), zusammen 4,35 Mio €
  = 37 % des Gesamtwerts. Das Kontingent für national vergebene Lose ist auf 20 %
  begrenzt (2,354 Mio €). **Es passen also nicht alle kleinen Lose hinein** — die
  App soll zeigen, welche Auswahl in das Kontingent passt, und die Wahl dem Planer lassen.
- Die Rechtsgrundlage zitiert diese Datei nicht; das ist eine Frage für die Vergabestelle.

## Ausprobieren

Neues Projekt mit Vorlage **2d** → Raumliste 01, dann Türliste 02 → Kosten 05 in
Grundlagen → Lose dem Kontingent zuordnen → Bauzeitenplan 03 laden, danach 04 als
neuen Stand: welche Lose und welche Vergabetermine rutschen?
