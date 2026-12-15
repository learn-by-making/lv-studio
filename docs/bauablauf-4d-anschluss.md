# Anschluss an bauablauf-4d

Was LV-Studio aus `bauablauf-4d` liest, damit die Kette
**IFC-Bauteil (GlobalId) → LV-Position (Los + OZ) → Vorgang → Woche** hält.
Alle Testdaten sind fiktiv.

## Raumliste aus dem Modell

`*_Raumliste.csv` hat das Spaltenlayout von `beispiele/Raumliste_*.csv`:

`Raum-Nr.; Raumbezeichnung; Geschoss; Fläche [m²]; Umfang [m]; LH; Belag Boden; Wand; Decke; Sockel; Öffnungen [m²]; Nutzungsart; Bemerkung`

- **Erkennung:** Jede Spalte wird ohne Zuordnung von Hand erkannt (Praxishaus 54 Räume, Eichenhain
  72, keine Warnung beim Einlesen). Getestet in `packages/tests/src/raumliste-modell.test.ts`.
- **Leere Spalte „Öffnungen":** Es wird keine Öffnung erfunden, und es wird nichts abgezogen. Ist
  die Spalte in **keinem** Raum gefüllt, steht genau eine Meldung da („… ist in keinem der 54 Räume
  gefüllt"): Die Wandflächen sind dann ohne Abzug gerechnet. Die Öffnungen kommen besser aus einer
  Türliste.
- **Bauabschnitt:** Eine eigene Spalte „Bauabschnitt" (auch „BA", „Abschnitt") wird erkannt, am
  Raum gespeichert (`Room.bauabschnitt`, gbn/13) und in jede Mengenzeile des Raums übernommen. Ohne
  diese Spalte bleibt ein „BA1" in „Bemerkung" eine Notiz — aus einer Notiz wird kein Bauabschnitt
  geraten. bauablauf-4d sollte die Spalte also schreiben.

## Mengenzeilen

Eine Mengenzeile (`Contribution`) kann nennen:

| Feld | Beispiel | Wofür |
|---|---|---|
| `elementId` | IFC-GlobalId `2O2Fr$t4X7Zf8NOew3FLOH` | Bauteil → Vorgang, Hervorheben im 3D |
| `bauabschnitt` | `BA2` | Kosten und Mittelabfluss je Bauabschnitt |
| `merkmale` | `{ "System": "Sprinkler", "Seite": "Süd" }` | unverändert durchgereicht, nie ausgewertet |

## Property Sets im IFC

Die Namen stehen fest (`modules/bim/src/lvs.ts`). Das Präfix `LVS_` kollidiert nicht mit
buildingSMART-`Pset_`.

| Pset | Eigenschaften | An | Bedeutung |
|---|---|---|---|
| `LVS_Bauteil` | Bauteilschluessel, Geschoss, Bauabschnitt, Seite, Schnitt | jedem Bauteil | was das Bauteil ist |
| `LVS_Zuordnung` | OZ (`;`-getrennt, z. B. `6.01.0010;6.01.0020`) | jedem Bauteil | welche Positionen es speist |
| `LVS_Raum` | Geschoss, Bauabschnitt, BelagBoden, Wand, Decke, Sockel, Nutzungsart | `IfcSpace` | Raumbuch |

`lvsAssignment(model)` liest je Bauteil seine OZ-Liste und bildet das Verzeichnis
OZ → GlobalIds. Eine OZ, die nicht aus ein bis vier Gliederungsebenen und der Position besteht
(seit GL.6; vorher nur `Los.Titel.Position`), wird **genannt**, nicht still
weggelassen. In den Demos: Bürohaus 1.433 Bauteile, 28 OZ in 9 Losen; Eichenhain 1.424 Bauteile, 25 OZ;
Praxishaus 811, 23 OZ; Werkhof 35, 13 OZ; keine fehlerhafte OZ. Im Elementfeld heißt die
Zuordnung `pset:LVS_Zuordnung.OZ`.

## TGA-Längen und Bekleidungen

- **Längen:** Kanäle, Rohre und Kabelrinnen (`IfcDuctSegment`, `IfcPipeSegment`,
  `IfcCableCarrierSegment`) bieten ihre Länge aus `Qto_*SegmentBaseQuantities.Length` als
  Mengenfeld an, eine senkrechte Steigleitung mit ihrer Länge. Der Beispiel-Regelsatz
  „Mengenermittlung TGA-Längen" prüft, ob die Länge da ist, und schlägt eine Liste je Bezeichnung
  vor. IFC2x3 (`IfcFlowSegment`) kennt diese Mengensätze nicht.
- **PredefinedType:** An `IfcCovering`, `IfcPlate`, `IfcMember`, den drei Segmenten und
  `IfcFireSuppressionTerminal` wird er gelesen. So trennt eine Liste CLADDING (Wand) von FLOORING
  (Boden) und CURTAIN_PANEL von einer Platte.
- **Bekleidungsflächen:** LV-Studio liest `Qto_CoveringBaseQuantities.NetArea` wie geschrieben und
  rechnet nichts um. Ein Werkzeug, das eine Wandbekleidung als Grundfläche misst, schreibt dort
  fast null. Das kann nur die Quelle richtigstellen (bauablauf-4d tut es: größte Seitenfläche).
  Eine hier geschätzte Seitenfläche wäre eine angenäherte Geometrie.

## Positionen aus Datei (`lvstudio-positionen/1`)

Ein anderes Werkzeug übergibt Positionen samt Mengenzeilen je Bauteil als Datei
(`<name>.positionen.json`). Der Baustein „Positionen aus Datei" liest sie und gibt sie wie jedes
Modul an das LV; Handwerte, Sperren und Konflikte bleiben dabei, wie sie sind. Format und Regeln:
`packages/module-api/src/positions-file.ts` (JSON Schema über `positionsFileSchema()`).

- Schlüssel kommen unter `extern:<modul>:` — eine Datei kann keine Position eines eingebauten Moduls
  übernehmen.
- `lot` je Position ergibt die OZ `6.01.0010`; ohne `lot` gilt Los 1.
- `quantity: null` heißt „Menge fehlt", nie 0. Weicht die Summe der Mengenzeilen von der Menge ab,
  wird das gemeldet und nicht korrigiert.
- Eine fehlerhafte Position wird mit Nummer und Grund genannt; die übrigen kommen ins LV.

Nicht zu verwechseln mit `lvstudio-vorschlaege/1`: das sind einzelne Befehle, die eine KI
vorschlägt.

## LV lesen (`lvstudio-lv/1`)

Zurück liest ein Werkzeug das LV über `lv-export` (siehe `docs/lv-json.md`): Los, OZ, Einheit,
Menge (leer statt 0), Einheitspreis, Auftragspreis je OZ aus der X86 (sonst aus dem gewählten X84),
die **entschiedene** Kostengruppe und die Mengenzeilen mit `elementId`. Eine vorgeschlagene
Kostengruppe steht dort nie; erst wenn der Planer sie übernimmt, gilt sie.

## Kostengruppen-Regeln (`lvstudio-kg-regeln/1`)

Beide Projekte lesen dieselbe Regeldatei: je Regel IFC-Klasse, optional Bauteiltyp
(`PredefinedType`), außen/innen (`IsExternal`) und tragend (`LoadBearing`), dazu die KG. Die
genaueste passende Regel gilt. Fehlt dem Bauteil eine Angabe, nach der eine Regel fragt, ist das
Ergebnis „unklar" — nie „innen" oder „nicht tragend". `faelle` sind Prüffälle (Angaben → erwartete
KG), die LV-Studio und bauablauf-4d gleich rechnen müssen.

- Beispiel: `beispiele/KG-Regeln_Beispiel_bauablauf-4d.kgregeln.json` (gekennzeichnet): die
  Tabelle von `bauablauf/analyse.py` (`einordnen`), 47 Regeln, 31 Fälle.
- **Was sich nicht übertragen lässt** — die Datei kennt nur Klasse, Bauteiltyp, außen/innen und
  tragend:
  - *Stichworte* in Name, Beschreibung und Material (Estrich, Fliesen, Maler, Unterdecke, Dach,
    Fassadenbekleidung, Trockenbau, Pfosten-Riegel bei Fenstern und Stäben); in bauablauf-4d gehen
    sie allen anderen Regeln vor.
  - *Systeme* der Rohrleitungen (Heizung 422, Abwasser 411, Löschwasser 474, sonst 412): Rohre
    haben im Beispiel keine Regel.
  - *Lage am Gebäuderand* als Ersatz für ein fehlendes `IsExternal`, und die Annahmen bei fehlenden
    Angaben (Wand ohne `IsExternal` 331, ohne `LoadBearing` tragend, Stütze und Tür ohne
    `IsExternal` innen). LV-Studio sagt dort „unklar".
  - *Brüstung, Trennwand, aussteifende Wand nach Bauteiltyp*: als Regel mit drei
    Bedingungen würde ein fehlender Bauteiltyp — bei IFC2x3-Wänden immer — jede Wand unklar machen.
    Diese Wände gehen nach außen/innen und tragend.
  - die Rückfälle, die bauablauf-4d selbst „niedrig" nennt: Platte nach außen/innen,
    Bekleidung ohne Bauteiltyp nach außen/innen. Neben „Paneel 337" würde eine außen/innen-Regel
    gleich genau sein und einen Widerspruch ergeben; ohne `IsExternal` würde sie jedes Paneel
    unklar machen. Bekleidungen vom Typ CLADDING gehen nach außen/innen.
  - die Rückfall-KG 300 („keine Regel, bitte prüfen"): hier „keine Regel".
- Fälle, in denen bauablauf-4d anders rechnet, tragen das in der Notiz („bauablauf-4d: 332").
  Wer die Fälle in bauablauf-4d nachrechnet, nimmt diese aus oder gleicht ab.
- **Bitte aus bauablauf-4d:** Fälle aus Bürohaus und Eichenhain ergänzen, und entscheiden, ob die
  Datei eine Bedingung „Stichwort" oder „System" braucht — das wäre `lvstudio-kg-regeln/2`.
- In einer Positionsdatei kann eine Mengenzeile die Angaben in `merkmale` mitbringen:
  `IfcKlasse`, `PredefinedType`, `IsExternal`, `LoadBearing` (ja/nein). Ohne Modell rechnet
  LV-Studio dann damit.

## Soll-Ist und Kosten (0057)

Arbeitsteilung: Bauablauf-Studio sagt, *wann* was gebaut wird und was es wert ist; LV-Studio, *was*
vergeben ist, zu welchem Preis, und was abgerechnet wird. Getauscht wird nur über Dateien mit
Versionskennung.

### LV-Studio → Bauablauf-Studio: Preise (`lvstudio-lv/1`, ergänzt)

Neu, alle optional (kein Bruch):

```json
{
  "format": "lvstudio-lv/1",
  "lvs": [{
    "name": "Trockenbau", "los": "3",
    "auftrag": { "auftragnehmer": "Musterbau GmbH", "datum": "2027-03-15", "quelle": "Musterbau GmbH (aus dem Preisspiegel)" },
    "positionen": [{
      "oz": "3.01.0010", "einheit": "m²", "menge": 120, "einheitspreis": 38.5,
      "auftragspreis": { "wert": 41.5, "quelle": "x84", "datei": "Musterbau GmbH (aus dem Preisspiegel)", "bieter": "Musterbau GmbH" },
      "mengenzeilen": [
        { "bezug": "bauteil", "id": "W-01", "elementId": "2O2Fr$t4X7Zf8NOew3FLOH", "menge": 90, "anteil": 0.75 },
        { "bezug": "bauteil", "id": "W-02", "elementId": "1kTvXnbbzCWw8lcMd1dR4o", "menge": 30, "anteil": 0.25 }
      ]
    }]
  }]
}
```

(gekürzt; erfundene Daten). Ohne X86/X84 auf der Kommandozeile gilt das Auftrags-LV der Bauphase.

### Bauablauf-Studio → LV-Studio: Terminplan (`bauablauf-plan/1`)

Der Baustein „Vergabeterminplan" und das Werkzeug Terminplan lesen den Plan-Export wie einen
Bauzeitenplan. Gelesen werden nur `format`, `start`, `ende`, `statusdatum` und je Vorgang
`gewerk`, `name`, `start`, `ende`, `abschnitt`:

```json
{ "format": "bauablauf-plan/1", "start": "2027-03-01", "ende": "2027-09-30",
  "vorgaenge": [ { "gewerk": "Trockenbau", "name": "Trockenbau EG BA1", "abschnitt": "BA1", "start": "2027-05-03", "ende": "2027-05-21" } ] }
```

Über den Terminplan nehmen Baustelleneinrichtung und Gerüst ihre Bauzeit aus dem echten Ablauf.
Nur der **aktuelle** Stand — ein Basisplan (Soll) steht nicht in `bauablauf-plan/1`.

### LV-Studio → Bauablauf-Studio: frühester Ausführungsbeginn (`lvstudio-fruehester-beginn/1`)

```json
{ "format": "lvstudio-fruehester-beginn/1", "erzeugt": "2026-10-30", "werkzeug": "LV-Studio",
  "lose": [ { "gewerk": "Trockenbau", "los": "3", "zuschlag": "2027-03-15", "vorlaufTage": 21, "nichtVor": "2027-04-05" } ] }
```

Zuschlag aus dem Vergabeterminplan + Vorlauf des Planers = „Anfang nicht früher als". Ein Los ohne
Zuschlagsdatum fehlt. JSON-Schema: `FRUEHESTER_BEGINN_SCHEMA` in `packages/termine`.

### Bauablauf-Studio → LV-Studio: Lose, Soll/Ist, Kalender (`bauablauf-plan/1`, 0061)

Zusätzlich gelesen: oben `basisplan`, `basisEnde`, `statusdatum`, `kalender { bundesland, schliesszeiten }`;
je Vorgang `id`, `lose`, `basisStart`, `basisEnde`, `istAnfang`, `istEnde`, `fortschritt`, `nichtVor`,
`nichtVorLv` (Datum oder der ganze Eintrag von LV-Studio). Ein Vorgang zählt für jedes seiner Lose; das
Los (erster OZ-Teil, „01“ = „1“) entscheidet das Gewerk im Projekt. Ohne `lose` über den Gewerk-Namen. Kalender-Abweichungen werden gemeldet, nie übernommen. Ohne Basisplan kein Soll.

In der Gegenrichtung (`lvstudio-fruehester-beginn/1`) schreibt LV-Studio `los` **so, wie das Projekt
es schreibt** („01“ bleibt „01“, `losText`): bauablauf-4d vergleicht `los` als Text mit dem ersten
OZ-Teil seiner Positionen, ein „1“ träfe dort kein „01“.

### Bauablauf-Studio → LV-Studio: Leistungsmeldung (`bauablauf-kosten/1`, 0061)

Gefunden oben, unter `kosten` (Plan) oder `auswertung` (Projektdatei). `leistungsstand()` in
`packages/abrechnung` ordnet `leistungsmeldung[]` über Los + OZ dem Auftrags-LV der Bauphase zu und
zeigt Soll, gebaut, % und Leistungswert **neben** dem LV — nie als LV-Menge, nie als Aufmaß. Unbekannte
OZ, fremde Lose, andere Einheiten und Mehrmengen werden gemeldet. `wochen[]` (kumuliert) sind die
Zeitachse der Kostenverfolgung.

### Was Bauablauf-Studio anpassen könnte

- `lvs[].auftrag` und `mengenzeilen[].anteil` lesen (optional);
- `lvstudio-fruehester-beginn/1` als „Anfang nicht früher als" lesen.
- die Liste aus 0061 („Was bauablauf-4d ändern sollte“), vor allem: Lose ohne führende Nullen
  vergleichen wie LV-Studio.
