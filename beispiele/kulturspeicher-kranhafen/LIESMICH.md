# Kulturspeicher Kranhafen (fiktiv) — Projektvorlage **bim**

Ein Getreidespeicher aus den 1920er-Jahren am (erfundenen) Kranhafen wird zur
Stadtbibliothek mit Veranstaltungssaal umgebaut. Bauherr, Ort, Büro und alle
Zahlen sind frei erfunden; das planende Büro ist „Büro Muster Architekten".
Das Modell wurde von Hand in Python geschrieben (`beispiele/_generator_v3/kranhafen.py`),
nicht in einem Autorensystem, und ist in keinem Viewer validiert.

**Gebäude:** 48,0 × 20,0 m, EG (Foyer, Saal, Café, Küche, Technik), 1.OG und 2.OG
(Lesesäle, Kinderbibliothek, Büros), 3.OG Speicherboden (Ausstellung, Werkstatt).
Einheiten Meter, Räume als Rechtecke, Türen mit zwei Raumbegrenzungen (Raum + Flur),
Fenster mit einer äußeren.
**Wände** tragen `Pset_WallCommon.IsExternal` (16 Außenwände, 9 Innenwände inkl. Brandwand)
und `Qto_WallBaseQuantities` mit `Length`, `Height` und `GrossSideArea` (Länge × Höhe aus
dem Wandkörper). `NetSideArea` fehlt bewusst: Türen und Fenster haben keine Geometrie und
kein `IfcRelVoidsElement`, die Öffnungen in der Wand sind also nicht exakt bekannt. Das
Gerüst (Workflow Übergeordnet) rechnet daraus Σ Länge × Höhe = 2.125,82 m² ohne Zuschläge.

**Gewerke:** Rohbau (Bestand), Fassade, Fenster, Trockenbau, Estrich, Bodenbelag,
Fliesen, Maler, Tischler, TGA, Bühnentechnik.

| Datei | Wofür |
|---|---|
| `01_Kranhafen_Modell_Stand-2026-10-05.ifc` | IFC4, 45 Räume, 57 Türen, 74 Fenster, Wände, Decken. **Mit Fehlern für die BIM-Prüfung** (s. u.) |
| `02_Kranhafen_Modell_Stand-2026-10-19.ifc` | Folgestand für den **Modellvergleich**; unveränderte Objekte haben dieselbe GlobalId |
| `03_Raumbuch_Kranhafen.xlsx` | Raumbuch des Büros (Stand 05.10.), weicht in 3 Räumen vom Modell ab → **Mengencheck** |
| `04_Modellanforderungen_Kranhafen.ids` | fiktive Informationsanforderung (buildingSMART IDS 1.0, nicht gegen die XSD geprüft) |
| `05_Kostenberechnung_Kranhafen.xlsx` | KG 300/400 nach Gewerken, netto (4,11 + 3,21 Mio €) → Grundlagen / Kosten |
| `06_Bauzeitenplan_Kranhafen.xlsx` | 15 Vorgänge 03/2027–12/2028, Vorgänger als Ende-Anfang |

## Eingebaute Fehler im Stand 05.10. (BIM-Prüfung, IDS)

| Wo | Was | Wer findet es |
|---|---|---|
| Räume 2.05 / 2.05 | Raumnummer doppelt (Büro Leitung und Büro; richtig wäre 2.06) | IFC-Raumdaten meldet es heute schon |
| Raum 1.09 Magazin | keine `Height` und keine Geometrie (Regalanlage offen) | „Lichte Höhe fehlt", „1 von 45 Räumen ohne lesbaren Umriss" |
| 3.OG „Kranbahnträger Bestand" | `IfcBuildingElementProxy` (Klasse beim Export nicht zugeordnet) | BIM-Prüfung |
| Tür T0.11 (Technik) | `Pset_DoorCommon` ohne `FireRating` | BIM-Prüfung, IDS KH-03 |
| Tür T0.10 (Küche) | `FireRating` = „T 30" (mit Leerzeichen, nicht in der Liste) | IDS KH-03 (Aufzählung) |
| Wand „Brandwand Achse 7" | in keinem Geschoss (`IfcRelContainedInSpatialStructure` fehlt) | BIM-Prüfung |
| Raum 3.08 Abstellraum | kein `Pset_SpaceCommon` → keine `Reference` | IDS KH-01 |
| Saal 0.02, Ausstellung 3.02 | Bodenbelag „Parkett": dafür hat `modules/flaechen` keine Position | heute **still**: keine Bodenposition, keine Meldung |

## Modellvergleich 05.10. → 19.10.

1.01 Lesesaal verkleinert (216 → 162 m²), **neu** 1.20 Stillarbeitsraum; 3.08
Abstellraum **entfällt**, **neu** 3.20 Lager Nord; der zweite Raum „2.05" heißt jetzt 2.06
(gleiche GlobalId, anderer Name); 1.09 hat Höhe 3,40 m und Geometrie; Proxy entfällt,
dafür ein `IfcBeam` (neue GlobalId); Tür T2.04 RS → T30-RS; 3.03 Seminarraum ein Fenster
mehr; Brandwand jetzt im EG. Unverändert falsch: T0.11 ohne FireRating, T0.10 „T 30".

## Mengencheck Raumbuch ↔ Modell

0.03 Café 104,50 statt 108,00 m²; 1.03 Medienraum LH 3,20 statt 3,40 m; 2.03
Zeitschriften 112,30 statt 108,00 m². Außerdem führt das Raumbuch 2.06, das
Modell zweimal 2.05 — das ist die Folge des Modellfehlers, keine vierte Abweichung.

## Ausprobieren

Neues Projekt mit Vorlage **bim** → Modell 01 laden → BIM-Prüfung und IDS 04
laufen lassen → Raumbuch 03 als zweite Quelle, Mengencheck → Modell 02 als
Folgestand, Modellvergleich → Kostenberechnung 05 und Bauzeitenplan 06 in Grundlagen.
