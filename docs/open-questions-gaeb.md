# Offene Fachfragen: GAEB und Aufmaß

Diese Fragen braucht eine Person mit der Norm, den GAEB-Unterlagen oder einem AVA-Programm. Nicht
aus dem Gedächtnis beantworten und den Exporter nicht nach einer Vermutung ändern: nur gegen das XSD
oder einen echten Import, mit Golden-Test. Was schon geprüft ist, steht in
[was-geprueft-ist.md](was-geprueft-ist.md). Neue Fragen bitte als Issue „Fachfrage“.

## AVA-Programme

- Lesen andere AVA-Programme die Dateien so, wie sie gemeint sind? Geprüft ist eines.
- Welche Kennung gibt ein Bieter im Rücklauf (X84) für den Bezug auf das versandte LV (X83) zurück,
  und behalten AVA-Programme `Description/@ID`? **Offen, Versuch mit einem AVA-Programm:**
  eine Datei mit unserem Schlüssel in `Description/@ID` (`tgGUID32`, im XSD 83 mit dem Vermerk „Die ID
  muss in 83 -> 84 Austausch erhalten bleiben“) versenden, in der AVA umgliedern, exportieren, sehen,
  was zurückkommt. Erst danach wird das Feld festgelegt (Entscheidung 0048). LV-Studio schreibt den
  Schlüssel **nicht** in die Datei; innerhalb von LV-Studio folgt er der Position durch jede
  Verschiebung (GL.7, `packages/app-state/src/identity.test.ts`).
- Erwarten einzelne AVA-Programme einen anderen Zeichensatz als UTF-8?
- Welcher freie GAEB-Viewer eignet sich für eine Selbstprüfung?

## Inhalt der GAEB-Datei

- **Position ohne Menge:** sie geht ohne `<Qty>` hinaus. Das ist XSD-gültig, die
  Fachdokumentation erlaubt das Weglassen aber nur mit `QtyTBD` oder `LumpSumItem`. Welcher Weg ist
  richtig?
- **Positionsarten** (Bedarf, Grund/Wahl, Stundenlohn, Ausführungsbeschreibung) werden noch nicht
  geschrieben und beim Import nicht gelesen. Jeder Text geht seit GL.6 als Hinweistext (`Remark`)
  hinaus und kommt als Text zurück; seit NE1b.2 auch der frühere Vortext (es gibt nur eine Art von Text).
- **Kurztextlänge:** DA XML kennt keine Höchstlänge. Kürzen AVA-Programme lange Kurztexte?
- **Mengeneinheiten:** die empfohlene Liste liegt nicht vor.
- **Lizenz** der XSD-Dateien und der STLB-Bau-Kennungen.
- **GAEB 90, GAEB 2000 und ÖNORM:** werden erkannt, nicht gelesen; die Satzbeschreibungen liegen
  nicht vor.

### Beantwortet (15.12.2026)

- **Zulage:** GAEB kennt keine Positionsart „Zulage“. Die Zulageposition ist eine Funktion von
  LV-Studio über GAEB hinaus. Gekennzeichnet wird sie, indem die Position auf ihre Grundposition
  Bezug nimmt und deutlich „Zulage zu …“ im Text steht.
- **Projektangaben:** für Leistungsbereich und Ersteller gibt es kein eigenes Element. Heute trägt
  die Datei nur den Namen des Vorhabens.
- **Geschätzte Mengen:** müssen nicht gekennzeichnet werden.
- **Normverweis im Langtext:** es gibt keine Vorgabe.
- **Raumnummern:** eine Zeile im Langtext, wenn man sie nennen möchte. Mit dem GAEB-Standard hat
  das nichts zu tun.

## Gliederung (0070, gelesen in der Fachdokumentation GAEB DA XML 3.3, Stand 2023-01)

Was die Fachdokumentation sagt: höchstens 5 Hierarchiestufen einschließlich Los (S. 23, S. 24); das
Los belegt die oberste Stufe, steht als `BoQBkdn` vom Typ `Lot` an erster Stelle und darf nur einmal
vorkommen (S. 78, Regeln 3 und 4 zu `BoQInfo`); vor `Item` höchstens fünf `BoQLevel` oder ein `Lot`
und vier `BoQLevel` (S. 78, Regel 6); die OZ hat höchstens 14 Stellen, Positionszähler und Index
eingeschlossen (S. 23, S. 25; S. 78, Regel 2: Summe der Längen aller `BoQBkdn` ≤ 14); Teilleistungen
stehen auf der jeweils niedrigsten Stufe (S. 24), ein Abschnitt mit Positionen hat keine
Unterabschnitte (S. 27); Hinweistexte haben keine OZ und stehen vor dem Teil, auf den sie sich
beziehen (S. 33). LV-Studio nimmt vier Ebenen (Entscheidung 0070).

Was sie nicht sagt:

- **Stellen je Ebene:** keine Höchstzahl je Hierarchiestufe; nur die Summe ≤ 14 und `Length = 1`
  für den Index (S. 78).
- **`Num` und `Alignment` in `BoQBkdn`:** kommen in der Fachdokumentation nicht vor.
- **Führende Nullen und Ausrichtung** der Teile einer OZ: keine Vorgabe; die Beispiele sind mit
  Nullen aufgefüllt (S. 24–25), und eine Stufe darf nicht nur aus Nullen bestehen (S. 23).
- **Schrittweite** der Nummerierung: keine Vorgabe; nur „eindeutig und aufsteigend“ (S. 23).
- **Das Element `Remark`** für Hinweistexte nennt die Fachdokumentation nicht beim Namen; das XSD
  nennt es „Hinweistext“ (`tgRemark`, `tgBoQBody`, `tgItemlist`). GL.6 schreibt Texte neben
  Gliederungspunkten, am Anfang des LV und zwischen Positionen als `Remark` an ihrer Stelle. Ob ein
  AVA-Programm einen `Remark` vor dem ersten Gliederungspunkt als Vorbemerkung zeigt und einen
  `Remark` am Ende des LV überhaupt zeigt, ist offen (Prüfung im AVA-Programm).
- **Das Los ohne Namen je Ebene:** die Bezeichnung „Los“ ist fest vorgegeben (S. 23), die anderen
  Stufen benennt der LV-Ersteller (S. 42). LV-Studio benennt keine Ebene. **Entschieden in GL.6
  (09.12.2026):** der Export schreibt jede Ebene als `BoQLevel`, auch die oberste, mit dem
  Namen ihres Gliederungspunkts; ein `Lot` entsteht nicht mehr. XSD (`tgBoQBkdnType`: `Lot`,
  `BoQLevel`, `Item`, `Index`) und Fachdokumentation (S. 78, Regel 6: höchstens fünf `BoQLevel`
  vor `Item`) lassen das zu; ein `Lot` ist eine Möglichkeit, keine Pflicht. Der Leser nimmt eine
  `Lot`-Ebene fremder Dateien als Ebene 1.

Neu aus GL.6 (10.12.2026):

- **Hinweistext ohne OZ:** `tgRemark` hat kein `RNoPart`, und Hinweistexte „erhalten keine
  Ordnungszahl“ (S. 33). Die OZ, die ein Hinweistext in LV-Studio hat, geht deshalb nicht in die
  Datei. Der Leser vergibt sie neu wie ein Einfügen zwischen den Positionen davor und danach (Mitte
  der Lücke, nach der letzten Position der nächste Zehner); eine in LV-Studio eingefügte Nummer kommt
  so meist gleich zurück, eine von Hand gesetzte nicht. Ob AVA-Programme Hinweistexte nummerieren,
  ist offen.
- **Vortext (Art `dokument`): entschieden (10.12.2026), gebaut in NE1b.** „Vortext wird ein
  Hinweistext“, und es gibt nur eine Art von Text: die Art `dokument` ist in `text` aufgegangen, jeder
  Text zwischen Positionen geht als `Remark` hinaus (`tgItemlist`, „Hinweistext“), nicht mehr als `Item`.
  Gelesen war: weder XSD noch Fachdokumentation nennen ein Element für einen Vortext; `PerfDescr` ist
  die Ausführungsbeschreibung (S. 29–30, S. 80), `Award/AddText` („Zusätzlicher Text“) hat keinen Platz im
  `Itemlist`. Offen bleibt nur, wie ein AVA-Programm einen `Remark` zeigt (Prüfung im AVA-Programm).
- **Fünf Ebenen:** GAEB erlaubt fünf `BoQLevel` (S. 78, Regel 6), LV-Studio vier (Entscheidung 0070).
  Eine Datei mit fünf Ebenen lehnt der Leser mit einem Satz ab, statt zwei Ebenen zusammenzulegen.
- **Positionen auf verschiedenen Ebenen:** „Die Teilleistungen werden der jeweils niedrigsten
  Hierarchiestufe zugeordnet“ (S. 24). **Entschieden (10.12.2026):** Positionen liegen immer auf der untersten
  Ebene, alle auf derselben; die App fügt aber nichts von selbst ein, und eine Ebene unter nur einem
  Gliederungspunkt bleibt erlaubt. `unevenOutline` (`packages/lv-model/src/outline.ts`) sagt es in
  einem Satz, der die abweichenden Gliederungspunkte nennt: als Hinweis über den Zeilen des LV, in der
  Einstellung „Gliederung“, bei „LV ausgeben“, beim Export und beim Lesen einer fremden Datei. Die Datei
  wird trotzdem geschrieben (schemagültig, gegen das XSD 3.3 geprüft) und gelesen; ob ein
  AVA-Programm sie liest, ist offen.

## Bezugspositionen (NE11.2, 10.12.2026, gelesen im XSD 3.3 und in der Fachdokumentation 3.3, Ausgabe 2023-01)

LV-Studio kann im Langtext einer Position auf eine andere verweisen („Ausführung wie Pos. 1.01.0010, jedoch
…“, Bezugsposition). Gespeichert wird der Schlüssel der Position, nie die OZ.

Was die Unterlagen sagen:

- **Kein Element für einen Verweis im Text.** Die Texttypen (`tgFText`, `tgp`, `tgspan`, `tgMLText`, auch
  `tgTextComplement`) kennen Absatz, Abschnitt, Teilabschnitt, Listen, Tabelle, Umbruch, Bild und
  Textergänzung, aber keinen Verweis auf eine andere Position.
- **Ein Kennzeichen am `Item`:** `RefDescr` (`tgRefDescr`, Werte `Ref` und `Rep`, im XSD nur als „Kennzeichen
  Bezugs-/ Wiederholungsbeschreibung“ erklärt) und in einer Auswahl `RefRNo` („Verweis auf Bezugsposition“)
  oder `RefPerfNo` („Verweis auf Ausfuehrungsbeschreibung“), beide `tgRefItem` mit `IDRef` (im 81, 82, 83
  und 86; nicht im 84). FD 4.4.4 (S. 30–32): eine Bezugsbeschreibung enthält die volle Beschreibung, eine
  Wiederholungsbeschreibung beginnt mit „Wiederholungsbeschreibung zu <OZ>, jedoch“ und enthält nur den
  geänderten Wortlaut; die Kennzeichnungen „werden vom Anwenderprogramm erstellt“; die Mengeneinheit darf
  sich nicht ändern; die Bezugsbeschreibung steht vor der Wiederholungsbeschreibung; eine
  Wiederholungsbeschreibung darf nicht auf eine andere verweisen. FD S. 79, Regel 1 zu `Item`: mit `RefRNo`
  kein `RefPerfNo`.

**Gebaut (NE11.2):** der Verweis geht als die Wörter hinaus, zu denen er aufgelöst wird: die OZ der
Bezugsposition beim Schreiben, im Langtext (`DetailTxt`). Kein `RefDescr`, kein `RefRNo`. Eine gelöschte
Bezugsposition steht als „[Bezugsposition nicht mehr im LV]“ im Text, und der Export warnt. Golden-Datei
`packages/tests/src/__golden__/bezug/bezugsposition.X83`, gültig gegen das XSD 3.3.

Offen:

- **`RefDescr` und `RefRNo` schreiben?** Dann erzeugt das AVA-Programm „Wiederholungsbeschreibung zu …,
  jedoch“ selbst, und unser Langtext dürfte den Bezug nicht noch einmal nennen (sonst steht er doppelt).
  Welcher Wert (`Ref` oder `Rep`) welche Beschreibung kennzeichnet, sagt das XSD nicht; die
  Fachdokumentation nennt die Werte nicht. Erst mit einem Versuch in einem AVA-Programm.
- **Bezugsposition kennzeichnen?** Nach FD 4.4.4 trägt auch die Bezugsposition die Kennzeichnung
  „Bezugsbeschreibung“. LV-Studio schreibt sie nicht.
- Der Baustein „Bezugspositionen finden“ schlägt nach den Regeln aus FD 4.4.4 vor (gleiche Einheit,
  Bezugsposition davor, kein Verweis auf eine Position, die selbst verweist); ob ein AVA-Programm einen
  Verweis im Text gegen diese Regeln prüft, ist offen.

## Formatierter Text (NE12.1, 10.12.2026, gelesen im XSD 3.3 und in der Fachdokumentation 3.3, Ausgabe 2023-01)

Vor dem Texteditor gelesen: welche Formatierung ein GAEB-Text trägt, und wo. XSD:
`GAEB_DA_XML_Lib_3.3_2021-05.xsd` und die Schemata 81, 82, 83, 84, 86 (die Phasen 81, 82, 83 und 86
übernehmen die Texttypen der Lib unverändert; nur das 84 schränkt `tgBoQText` und `tgFTextTC` ein).
Fachdokumentation (FD): Seiten des PDF.

**Wo welcher Texttyp steht:**

| Stelle | Element und Typ | Was darin stehen darf |
|---|---|---|
| Langtext einer Position, eines Hinweistexts (`Remark`) und einer Ausführungsbeschreibung | `Description/CompleteText/DetailTxt` (`tgBoQText`) mit `Text` (`tgFTextTC`), dazu `TextComplement`, `attachment` (URI) | `p`, `div`, `span`, `ul`, `ol`, `table`, `br`, `page` (Seitenumbruch), `Image`, `TextComplement`; Attribute `style`, `textWidth` |
| Kurztext (auch der eines `Remark`) | `OutlineText/OutlTxt` (`tgOutlTxt`) mit `TextOutlTxt` (`tgMLText`), dazu `TextComplement` | `p` (`tgpMLText`: nur `span`, `br`), `div`, `span`, `br`: **keine Liste, keine Tabelle, kein Bild** |
| Bezeichnung eines Gliederungspunkts | `BoQCtgy/LblTx` (`tgMLText`) | wie der Kurztext |
| Zusätzlicher Text | `AddText` (`tgAddText`): `OutlineAddText` (`tgMLText`, optional) und `DetailAddText` (`tgFText`); im 83 in `Award` vor dem `BoQ` und am Ende von `GAEB` nach `Award` | `tgFText` wie `tgFTextTC`, ohne `TextComplement` |

**Die Bausteine des formatierten Texts:** ein Absatz `p` (`tgp`) hält `span`, `br` und `image`; ein `span`
(`tgspan`) ist reiner Text mit den Attributen `class` und `style`, er hält kein weiteres Element; `ul` und `ol`
halten `li` (das `ol` dazu `start`); ein `li` hält `p`, `div`, `span`, `br` und wieder `ul` oder `ol` (Listen
lassen sich schachteln); eine Tabelle `table` hält `tr` mit `th` und `td`; ein Bild `Image` ist Base64 mit `Type`
`image/jpeg`, `image/gif` oder `image/png`.

**Die Formatierung selbst steht im Attribut `style`** (`tgAttStyle`, im XSD nur „Der Wertevorrat des Style
Attributes wird in der Dokumentation erklaert“). FD 11.3.2 (S. 82–85): Syntax `style="Eigenschaft: Wert; …"`;
Eigenschaften u. a. `font-weight` (Schriftgewicht, Wert `bold` = fett), `font-style` (`italic` = kursiv),
`text-decoration` (`underline`, `line-through`, `overline`), `font-size`, `color`, `background`, `vertical-align`
(hoch- und tiefgestellt), `text-align`, `font-family`, Ränder, `list-style` für `ul` und `ol` (`disc`, `circle`,
`square`, `decimal`, römisch, alphabetisch), Rahmen, `line-height`, `text-indent`, Tabulatoren. Die Tabelle der
FD ist im PDF in Spalten gesetzt, die sich beim Lesen mischen; eindeutig sind die Eigenschaftsnamen, die Werte
`bold`, `italic`, `underline` und das Beispiel auf S. 91 (`<span style="text-decoration:underline">`).

**Was die FD sonst sagt:** FD 11.3.1 (S. 82): „Langtextbeschreibungen im LV, wie die Vor- bzw. Nachbemerkungen
zum LV und die Langtexte zu Hinweisen, Ausführungsbeschreibungen und Positionen, können als formatierter Text
gestaltet werden“; das Layout des Ausdrucks bestimmt das lesende Programm, feste Seitenbezüge sind nicht erlaubt,
`textWidth` soll wegbleiben. FD 4.4.5 (S. 33): Zusätzliche Texte stehen am Anfang oder Ende des LV, „zum Beispiel
am Anfang des LV als Vorbemerkungen oder als Baubeschreibung“; Hinweistexte stehen vor dem Teil, auf den sie sich
beziehen. FD 4.6.16 (S. 44): Textergänzungen sind in allen Langtexten zulässig, in Kurztexten nur die des
Ausschreibenden, jede mit eindeutiger Nummer, im X84 unverändert zurück. FD S. 90: eine Position mit Bild
(breite Bilder passt das lesende Programm ein).

**Was LV-Studio davon schreibt (NE12):** Absätze, **fett** (`<span style="font-weight:bold">`) und Listen
(`ul`, `ol`, bis drei Ebenen, geschachtelt im `li`) im Langtext (`DetailTxt/Text`); Felder und Verweise als die
Wörter, zu denen sie beim Schreiben aufgelöst werden. Der Kurztext bleibt ohne Formatierung (eine Liste hätte
dort keinen Platz). Nicht gebaut: kursiv, unterstrichen, Tabellen, Bilder, Textergänzungen, `AddText`.

Offen:

- **Zeigen AVA-Programme `style="font-weight:bold"` und geschachtelte Listen?** Erst mit einem Versuch.
- **Vorbemerkungen als `AddText` oder als Hinweistext am Anfang des LV?** Die FD nennt für Vorbemerkungen den
  Zusätzlichen Text; LV-Studio schreibt die Vorbemerkungen heute in keine GAEB-Datei (sie gehen als eigene
  Ergebnisdatei hinaus), ein Text am Anfang des LV geht als `Remark` hinaus (GL.6).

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
