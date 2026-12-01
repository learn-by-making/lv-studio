# Aufmaß-Anleitung — Flächengewerke

Erzeugt am 2026-10-06 für Bürohaus Lindenhof · gbn-vorlage/1

## Was gemessen wird

Je Raum eine Zeile mit diesen Angaben:

| Spalte | Einheit | Wofür | Beispiel |
|---|---|---|---|
| **Raumnummer** | — | Zuordnung und Gruppierung | `1.02` |
| **Raumname** | — | Zuordnung und Gruppierung | `Büro` |
| **Geschoss** | — | Zuordnung und Gruppierung | `1. OG` |
| **Bodenfläche** | m² | Zementestrich, Nutzestrich versiegelt, Putz Decke, Bodenfliesen, Anstrich Decke, Teppich, Linoleum, Kautschuk | `19,85` |
| **Umfang** | m | Putz Wand, Wandfliesen, Fliesensockel, Anstrich Wand, Sockelleiste Holz | `18,20` |
| **Lichte Höhe** | m | Putz Wand, Anstrich Wand | `2,75` |
| **Belag Boden** | — | Nutzestrich versiegelt, Bodenfliesen, Teppich, Linoleum, Kautschuk | `Teppich` |
| **Belag Wand** | — | Putz Wand, Wandfliesen, Anstrich Wand | `Anstrich` |
| **Belag Decke** | — | Putz Wand, Putz Decke, Anstrich Decke | `Abhangdecke` |
| **Sockel** | — | Fliesensockel, Sockelleiste Holz | `Holz` |
| **Öffnungen** | — | Putz Wand, Wandfliesen, Fliesensockel, Anstrich Wand, Sockelleiste Holz | `T 2,15; F 3,41 ×2` |

### Hinweise

- **Lichte Höhe:** Ohne lichte Höhe entfallen die Wandpositionen des Raums — sie werden nicht geschätzt.
- **Belag Decke:** Steuert zusätzlich, ob die Wandhöhe bis zur Rohdecke gerechnet wird (bei Abhangdecke).
- **Öffnungen:** Je Öffnung Art und Fläche: T für Tür, F für Fenster. Mehrfach gleiche mit ×n. Türen zählen auch für die Sockelabzüge.

## Schreibweise der Beläge

Nur diese Wörter erkennt die Auswertung — je Bauteil die hier genannten.
Ein anderes Wort erzeugt für dieses Bauteil **keine** Position, und zwar
ohne Fehlermeldung. Lieber hier abgleichen als hinterher suchen.

- **Belag Boden:** Estrich · Fliesen · Teppich · Linoleum · Kautschuk
- **Belag Wand:** Anstrich · Wandfliesen
- **Belag Decke:** Putz · Abhangdecke
- **Sockel:** Fliesensockel · Holz

## Daraus entstehen

Mit der Abrechnungseinheit, in der sie abgerechnet werden. Die Einheit ist
die Rechenvorschrift: nach Fläche gemessen passt nicht zu einer Position,
die pauschal oder nach Volumen abgerechnet wird.

| Titel | Position | Abrechnung | Einheit |
|---|---|---|---|
| 01 | Zementestrich | Fläche | m² |
| 01 | Nutzestrich versiegelt | Fläche | m² |
| 02 | Putz Wand | Fläche | m² |
| 02 | Putz Decke | Fläche | m² |
| 03 | Bodenfliesen | Fläche | m² |
| 03 | Wandfliesen | Fläche | m² |
| 03 | Fliesensockel | Länge | m |
| 04 | Anstrich Wand | Fläche | m² |
| 04 | Anstrich Decke | Fläche | m² |
| 05 | Teppich | Fläche | m² |
| 05 | Linoleum | Fläche | m² |
| 05 | Kautschuk | Fläche | m² |
| 05 | Sockelleiste Holz | Länge | m |

## Angewandte Regeln

- **Putz** · Öffnungen in Wandflächen werden abgezogen ab: 2,50 m² je Öffnung — **vom Planer zu bestätigen**
- **Putz** · Wandhöhe über Abhangdecke hinaus (bis Rohdecke): 0,30 m — **vom Planer zu bestätigen**
- **Fliesen** · Öffnungen werden abgezogen ab: 0,10 m² je Öffnung — **vom Planer zu bestätigen**
- **Fliesen** · Fliesenhöhe Wand: 2,00 m — **vom Planer zu bestätigen**
- **Fliesen** · Abzug Fliesensockel je Tür: 1,01 m — **vom Planer zu bestätigen**
- **Estrich** · Aussparungen werden abgezogen ab: 0,10 m² je Aussparung — **vom Planer zu bestätigen**
- **Maler** · Öffnungen in Wandflächen werden abgezogen ab: 2,50 m² je Öffnung — **vom Planer zu bestätigen**
- **Bodenbeläge** · Aussparungen werden abgezogen ab: 0,10 m² je Aussparung — **vom Planer zu bestätigen**
- **Bodenbeläge** · Abzug Sockelleiste je Tür: 1,01 m — **vom Planer zu bestätigen**

---

Diese Vorlage sagt, was **diese** Gewerke brauchen. Ob das Projekt weitere
hat, sagt sie nicht. Die Regelwerte sind Platzhalter, bis ein Planer sie
bestätigt.
