import type { TipText } from './texts-tracks.js';

/**
 * Texts for every block of the Baukasten (`BLOCKS` in packages/workflow),
 * including the replaced entries and the AI blocks (0044 §1).
 *
 * Derived from the catalogue's descriptions but written as help: what the
 * block does, what it never does, and — for a block that cannot run — that it
 * is „Vorschau“ or „geplant“ and why. A block without an entry gets no tip;
 * the coverage test over `BLOCKS` names it.
 */
export const BLOCK_TEXTS: Readonly<Record<string, TipText>> = {
  raumliste: {
    short: 'Räume aus Tabelle oder Raumbuch: die Quelle für Flächenmengen',
    long: 'Liest Räume mit Nummer, Name, Geschoss, Flächen und Belägen aus Tabelle oder Raumbuch. Spalten werden mit Güte erkannt und sind korrigierbar. Ein Raum ohne lichte Höhe wird mit Grund übersprungen.',
  },
  tuerliste: {
    short: 'Türen mit beiden Räumen, für Zargen und Übergangsprofile',
    long: 'Liest Türen mit Breite, Höhe und den Räumen auf beiden Seiten. Daraus folgen Mengen aus Beziehungen, etwa ein Belagswechsel unter der Tür. Fehlt die zweite Seite, bleibt sie fehlend; eine Außenwand wird nie angenommen.',
  },
  einbauten: {
    short: 'Bodeneinläufe, Revisionsklappen und Ähnliches je Raum und Bauteil',
    long: 'Liest Einbauten mit Art, Raum, Bauteil und Anzahl. Das Bauteil entscheidet, welches Gewerk die Arbeit abrechnet. Ein Bauteil, das sich nicht Boden, Wand oder Decke zuordnen lässt, bleibt mit Grund draußen.',
  },
  bim: {
    short: 'Räume und Elementlisten direkt aus dem IFC-Modell lesen',
    long: 'Liest Räume, Beläge und Öffnungen aus dem IFC-Modell. Ein zweiter Ausgang liefert Elementlisten je IFC-Typ. Geometrie wird nur gelesen, wo sie exakt lesbar ist; der Rest bleibt mit Grund draußen.',
  },
  flaechengewerke: {
    short: 'Boden, Wand und Decke aus der Raumliste, mit Abzugsregeln',
    long: 'Rechnet je Raum Boden-, Wand- und Deckenflächen nach den Abzugsregeln des Gewerks. Jede Menge behält ihre Räume und einen Rechenweg in Worten. Ein Regelwert ohne Eintrag wird nicht angewandt, und der Rechenweg sagt das.',
  },
  lv: {
    short: 'Positionen sammeln, bearbeiten und als LV übergeben',
    long: 'Sammelt die Positionen aller Generatoren zu einem LV mit Titeln. Sperren und Werte von Hand bleiben bei jedem neuen Lauf erhalten; eine abweichende Quelle wird ein Konflikt. Von hier gehen GAEB, PDF und CSV hinaus.',
  },
  mengencheck: {
    short: 'Mengen plausibilisieren: meldet Auffälliges, ändert nichts',
    long: 'Der Mengencheck vergleicht Wand zu Boden, sucht Ausreißer, Nullmengen und Mengen ohne Quelle. Ein Check meldet nur, er ändert keine Zahl. Jeder Befund nennt seine Zahlen; Grenzwerte sind Plausibilitätsbänder, keine Norm.',
  },
  qualitaetspruefung: {
    short: 'Alter Eintrag, läuft nicht: ersetzt durch „Qualitätsprüfung (LV)“',
    long: 'Dieser Eintrag stammt aus einer früheren Fassung und bleibt nur, damit gespeicherte Workflows sich öffnen lassen. Er läuft nicht und liefert kein Ergebnis. Die Prüfung macht jetzt der Baustein „Qualitätsprüfung (LV)“.',
  },
  produktcheck: {
    short: 'Produktangaben auf Neutralität prüfen: meldet, ändert nichts',
    long: 'Sucht Herstellernamen im Text, ein fehlendes „oder gleichwertig“ und Leitfabrikate ohne Kriterien. Ohne Leitfabrikat-Liste sind die Listenprüfungen „nicht geprüft“. Ein Check meldet nur, er ändert nichts.',
  },
  aufmassvorlage: {
    short: 'Vorgeben, was auf der Baustelle gemessen werden muss',
    long: 'Erzeugt eine Messliste mit Spalten aus den Positionen und den erlaubten Schreibweisen der Beläge. Die Datei trägt eine Kennung, damit sie ausgefüllt ohne Spaltenraten zurückkommt. Gemessen wird draußen, gerechnet hier.',
  },
  vorbemerkungen: {
    short: 'Eigene Textbausteine und erzeugte Abschnitte zusammenstellen',
    long: 'Verwaltet eigene Textbausteine mit Platzhaltern und ordnet sie Titeln zu. Geschrieben werden nur Abschnitte über die eigene Arbeit: Quellen, Regelwerte, Rechenwege, Ausgelassenes. Normtexte und Vortexte liefert LV-Studio nicht.',
  },
  projektbeschreibung: {
    short: 'Bauvorhaben, Beteiligte und Termine für Deckblatt und LV-Kopf',
    long: 'Erfasst Bauvorhaben, Bauort, Beteiligte, Vergabenummer und Termine. Jedes Feld sagt, wo es erscheint: Deckblatt, LV-Kopf oder GAEB-Datei. Was dem Deckblatt noch fehlt, wird genannt.',
  },
  list2lv: {
    short: 'Beliebige Listen in Positionen wandeln, Gruppierung frei wählbar',
    long: 'Wandelt Fenster-, Tür- oder freie Listen in Positionen; gleiche Merkmale werden eine Position. Der Planer entscheidet, welche Spalten gleich sein müssen und woraus die Menge kommt. Eine Zeile ohne Mengenwert bleibt draußen und wird genannt.',
  },
  mengenfaecher: {
    short: 'Ein Aufmaß, mehrere Positionen: m³, m² und m aus einer Zeile',
    long: 'Macht aus einem gemessenen Bauteil mehrere Positionen, etwa Beton, Schalung und Fugen. Ein Faktor wie die Wanddicke wird vorgeschlagen und vom Planer bestätigt. Ohne Faktor keine Menge; die Zeilen werden genannt.',
  },
  leistungsfaecher: {
    short: 'Leistungen, die aus keiner Menge folgen: Neben- und Besondere',
    long: 'Listet Nebenleistungen, Besondere Leistungen und Standardpositionen eines Gewerks. Eine Nebenleistung geht nur in die Vorbemerkungen, nie als Position. Besondere Leistungen werden Position, wenn der Planer es will.',
  },
  bauteilvorgaben: {
    short: 'Was ein Bauteil können muss: ein eigener Katalog',
    long: 'Ein Katalog je Bauteiltyp in den eigenen Einstellungen, exportierbar. Vorgaben aus Unterlagen werden mit Herkunft gelesen und einmal zugeordnet. Ein Leitfabrikat steht nur mit Kriterien und nur auf Wunsch.',
  },
  lvmorph: {
    short: 'Alter Eintrag, läuft nicht: Formate wandelt jetzt der „Wandler“',
    long: 'Dieser Eintrag stammt aus einer früheren Fassung und bleibt nur für gespeicherte Workflows; er läuft nicht. Formate wandeln macht jetzt der Baustein „Wandler“. Titel umbauen und neu nummerieren macht der Baustein „LV-Morph“.',
  },
  wandler: {
    short: 'Eine Datei von einem Format ins andere, mit Grund, wo es nicht geht',
    long: 'Wandelt zwischen Excel, CSV, PDF, GAEB, Word, IFC, LV-Studio-JSON und Text. Was ein Zielformat nicht tragen kann, wird mit Grund gemeldet, nie still weggelassen. Gewandelt wird in diesem Browser; nichts wird hochgeladen.',
  },
  'eigene-regeln': {
    short: 'Geprüfte eigene Abzugswerte als Datei ein- und ausgeben',
    long: 'Ein Regelsatz trägt Zahlen mit Abschnitt und Normausgabe, nie den Wortlaut einer Norm. Beim Einlesen ist jeder Wert im neuen Projekt erneut zu bestätigen. Ein Wert mit abweichender Einheit wird nicht übernommen.',
  },
  'bim-pruefung': {
    short: 'IFC-Modell gegen Regelsatz oder IDS prüfen: meldet, ändert nichts',
    long: 'Prüft das Modell gegen einen Regelsatz des Workflows oder eine IDS-Datei: Eigenschaften, Werte, Räume, Maße. Befunde tragen genaue Zahlen mit Messart und lassen sich als BCF ausgeben. Das Modell bleibt unverändert.',
  },
  informationsauswertung: {
    short: 'Elemente einer IFC-Klasse als Liste, mit Gruppierungsvorschlag',
    long: 'Stellt alle Elemente einer IFC-Klasse als Liste mit wählbaren Parametern dar. Die Gruppierung ist ein Vorschlag mit Anzahl und genauen Summen. Elemente ohne Wert im Auswahlfeld werden als unklar gezählt, nicht still aussortiert.',
  },
  modellvergleich: {
    short: 'Zwei Stände eines IFC-Modells vergleichen: neu, entfernt, geändert',
    long: 'Vergleicht zwei Modellstände über die GlobalId der Elemente. Jedes Element ist neu, entfernt oder geändert, mit den betroffenen Werten. Der Vergleich meldet nur und ändert keines der Modelle.',
  },
  'gaeb-tabelle': {
    short: 'Ein LV aus GAEB lesen (X81–X83, X84 und X86 mit Prüfhinweis) und weitergeben',
    long: 'Liest eine GAEB-Datei und gibt das LV am Ausgang weiter. Gelesen wird mit dem eigenen GAEB-Leser, an Dateien aus einem AVA-Programm geprüft; Ergebnis prüfen. Fehlende Mengen bleiben leer; lvstudio-lv/1, GAEB 90 und GAEB 2000 werden mit Grund abgelehnt.',
  },
  'tabelle-gaeb': {
    short: 'Ein LV oder eine Liste als GAEB-Datei schreiben, nur auf Klick „Schreiben“',
    long: 'Das Format steht in der Einstellung: X81, X82 oder X83; X84, X86 und DA11 sind geplant und werden mit Grund abgelehnt. Ein Lauf schreibt nichts; erst „Schreiben“ legt die Datei ab, mit Datei-ID. Gegen XSD 3.3 und 3.2 geprüft und in einem AVA-Programm ohne Fehler eingelesen; vor dem Versand in der eigenen AVA kontrollieren.',
  },
  'ifc-tabelle': {
    short: 'Räume oder eine Elementklasse aus dem Modell als Tabelle',
    long: 'Stellt Räume oder die Elemente einer IFC-Klasse als Tabelle dar. Jeder Wert nennt seine Herkunft: Basismenge, Property-Set oder Geometrie. Ein leeres Feld bleibt leer.',
  },
  'excel-tabelle': {
    short: 'Ein Blatt aus xlsx oder CSV als Tabelle lesen',
    long: 'Liest ein Tabellenblatt aus xlsx oder CSV. Verbundene Zellen werden gemeldet und nicht aufgefüllt, weil ihre Bedeutung offen ist. Die Tabelle lässt sich in jeden Baustein mit Listen-Eingang führen.',
  },
  'kostenberechnung-lesen': {
    short: 'Kostengruppen nach DIN 276 und Beträge aus Excel oder CSV',
    long: 'Liest Kostengruppennummern und Beträge, ohne Bezeichnungstexte der Norm. Summen werden nachgerechnet; eine Abweichung wird gemeldet, nie korrigiert. Das Ergebnis speist den Kostenabgleich.',
  },
  herstellertexte: {
    short: 'Ausschreibungstexte von Herstellern lesen, Namen mit Grund markiert',
    long: 'Liest Ausschreibungstexte von Herstellern als Text. Herstellernamen werden mit Grund markiert, Kennwerte mit Fundstelle. Eine Fabrikatsvorgabe entsteht daraus nicht, sondern nur durch einen Haken des Planers.',
  },
  'leitfabrikat-liste': {
    short: 'Produkte je Gewerk mit Kriterien aus einer Excel-Liste',
    long: 'Liest je Gewerk Produkte, Kriterien und die Spalte „Name ausschreiben“. Ein Produkt ohne Kriterien wird gemeldet. Die Liste speist Neutralisieren, Produktcheck und Produktmatrix.',
  },
  neutralisieren: {
    short: 'Text rein, Text raus: Fabrikatnamen raus, Kriterien bleiben',
    long: 'Entfernt Fabrikat- und Markennamen aus einem Text. Ein angehakter Name bleibt mit der Gleichwertigkeitsformulierung des Büros, die nie doppelt angehängt wird. Ein entfernter Name ohne Kriterien wird gezählt und gemeldet.',
  },
  'lv-vergleich': {
    short: 'Büro-LV, Fremd-LV oder eigenes LV Position für Position vergleichen',
    long: 'Stellt zwei LVs gegenüber und ordnet jede Position als gleich, geändert, nur links oder nur rechts ein. Der Vergleich ändert keines der beiden LVs. Unterschiede lassen sich einzeln ansehen.',
  },
  'uebernehmen-bewerten': {
    short: 'Positionen aus Vorlagen markieren: übernehmen, prüfen, verwerfen',
    long: 'Jede Position einer Vorlage wird als übernehmen, prüfen oder verwerfen markiert. Das Ergebnis ist ein Gliederungsvorschlag. Mengen bleiben offen, weil sie zum neuen Projekt gehören.',
  },
  'positionen-aus-datei': {
    short: 'Positionen samt Mengenzeilen je Bauteil aus einem anderen Werkzeug übernehmen',
    long: 'Liest eine Positionsdatei (lvstudio-positionen/1), etwa aus bauablauf-4d, und gibt die Positionen an das LV. Handwerte, Sperren und Konflikte bleiben. Eine fehlerhafte Position wird mit Nummer und Grund genannt, eine fehlende Menge bleibt leer.',
  },
  'assign-quantities': {
    short: 'Gerechnete Mengen auf die Positionsliste legen, nie geraten',
    long: 'Nimmt die Positionsliste und die gerechneten Positionen. Eine Menge kommt nur auf die Position mit demselben Schlüssel; ähnliche Texte zählen nicht. Eine Position ohne Menge bleibt leer und wird gemeldet, eine Menge ohne Position wird Befund, eine andere Einheit wird nicht übernommen.',
  },
  schaetzpreise: {
    short: 'Preisvorschläge aus eigenen Vergaben; gesetzt erst nach Bestätigung',
    long: 'Schlägt Einheitspreise aus eigenen Vergaben und Preislisten vor. Ein Vorschlag ist kein Preis: er wird erst nach Bestätigung als Wert von Hand mit Grund übernommen. Ohne Vorschlag bleibt der Preis leer.',
  },
  kostenabgleich: {
    short: 'LV-Summen gegen die Kostenberechnung: meldet, ändert nichts',
    long: 'Vergleicht LV-Summen mit der Kostenberechnung je Kostengruppe und Gewerk. Positionen ohne Preis werden gezählt. Der Abgleich meldet nur, er ändert keinen Preis.',
  },
  'ava-rueckimport': {
    short: 'X82, X84 oder X86 einlesen und mit dem eigenen LV abgleichen',
    long: 'Liest Rückläufe aus der AVA und gleicht sie mit dem eigenen LV ab. Was übernommen wird, wird je Datei gewählt. Konflikte mit Werten von Hand werden gemeldet, nie überschrieben.',
  },
  'ava-austausch': {
    short: 'Was an welche AVA ging, was zurückkam, und wo jede Position steht',
    long: 'Führt das Austauschprotokoll je Versand und Rücklauf und zeigt je Position, ob sie versandt, geändert, zurück, übernommen oder im Konflikt ist. Vor dem Versand läuft eine Prüfliste; sie hält nur an, wenn das so eingestellt ist. Übernommen wird nie von selbst.',
  },
  preisspiegel: {
    short: 'Angebote je Position nebeneinander: Minimum, Median, Maximum',
    long: 'Stellt mehrere Angebote aus X84-Dateien je Position nebeneinander, mit Minimum, Median, Maximum und Abweichung vom Schätzpreis. Es gibt keine Wertung und keine Rangfolge. Die Vergabeentscheidung bleibt beim Planer und in der AVA.',
  },
  'preisdatenbank-uebernehmen': {
    short: 'Preise eines Preisspiegels in die eigene Preisdatenbank, nur auf Klick',
    long: 'Legt jeden Preis des Preisspiegels mit Bieter, Angebotsdatum und Vergabe in der Preisdatenbank ab, wie angeboten und nicht indexiert. Geschrieben wird nur auf Klick „Übernehmen“. Ein Bieter, der schon drin ist, wird gemeldet; ein fehlendes Angebotsdatum nicht geraten.',
  },
  'pdf-kommentare': {
    short: 'Anmerkungen aus PDF oder Anmerkungsliste lesen und der OZ zuordnen',
    long: 'Liest Kommentare aus einem PDF oder einer Anmerkungsliste als CSV oder xlsx. Jeder Kommentar wird einer OZ zugeordnet. Was sich nicht zuordnen lässt, wird gemeldet.',
  },
  hinweistabelle: {
    short: 'Kommentare als Tabelle mit Antwort und Status, als xlsx',
    long: 'Führt Kommentare mit Nummer, OZ, Hinweis, Antwort und Status. Die xlsx trägt eine Kennung, damit sie ausgefüllt ohne Raten zurückkommt. Die Tabelle ändert das LV nicht.',
  },
  einarbeiten: {
    short: 'Vom Hinweis zur Position: Ziel im LV zeigen, erledigt markieren',
    long: 'Zeigt je offenem Hinweis die Zielposition im LV. Die Änderung macht der Planer; als erledigt markieren schreibt ins Protokoll. Nichts wird von selbst eingearbeitet.',
  },
  grundlagenregister: {
    short: 'Pläne und Dokumente mit Nummer, Index, Stand und Prüfvermerk',
    long: 'Führt alle Pläne und Dokumente mit Plannummer, Index, Stand und Prüfvermerk. Ein höherer Index macht den alten überholt. Die Workflows, die den Plan lesen, werden zum Nachziehen gemeldet.',
  },
  'plan-ansicht-pdf': {
    short: 'Einen Vektor-PDF-Plan mit Linien, Texten und Blöcken lesen',
    long: 'Liest einen Vektor-PDF-Plan als Zeichnung mit Linien, Texten und Blöcken. Was nicht ausgewertet wird, wird gezählt und genannt. Ein gescannter Plan enthält keine Vektoren und lässt sich nicht auswerten.',
  },
  'ifc-ansicht': {
    short: 'Das Modell ansehen, nur mit exakt lesbarer Geometrie',
    long: 'Zeigt das Modell mit der Geometrie, die sich exakt lesen lässt; der Rest wird mit Grund genannt. Räume und Bauteile lassen sich wählen. Befunde der BIM-Prüfung und Zeilen der Informationsauswertung werden hervorgehoben.',
  },
  vergabeterminplan: {
    short: 'Vergabe- und LV-Termine je Los rückwärts aus dem Bauzeitenplan',
    long: 'Rechnet aus dem Bauzeitenplan rückwärts, wann Vergabe und LV je Los fertig sein müssen. Ein Los ohne Kostenschätzung wird vorläufig mit den längeren Fristen gerechnet und so markiert. Ins Projekt kommt der Plan erst, wenn der Planer ihn übernimmt.',
  },
  vorlagenbibliothek: {
    short: 'Büro-Standard-LVs, Positionen und Textbausteine als Vorlage',
    long: 'Hält Büro-Standard-LVs, Positionen und Textbausteine. Die Bibliothek gehört zu den eigenen Einstellungen, nicht zum Projekt. Positionen kommen ohne Menge und Preis.',
  },
  'lv-morph': {
    short: 'LV umbauen: Titel, OZ-Maske, Nummerierung; erst als Vorschau',
    long: 'Legt Titel zusammen, teilt oder benennt sie um und ändert OZ-Maske und Nummerierung. Jede Änderung erscheint zuerst als Vorschau. Übernehmen ist ein einziger Rückgängig-Schritt; feste OZ bleiben stehen.',
  },
  'mengen-aus-pdf': {
    short: 'Flächen, Längen und Stück aus einem Vektor-PDF, nur kalibriert',
    long: 'Misst Flächen, Längen und Stückzahlen in einem Vektor-PDF-Plan. Ohne Kalibrierung entsteht keine Menge. Die Aufmaßtabellen gehen über „Listen → LV“ ins LV.',
  },
  'kostengruppen-din276': {
    short: 'Jeder Position eine Kostengruppe; Widersprüche werden gemeldet',
    long: 'Ordnet jeder Position eine Kostengruppe zu, aus Kostenberechnung, IFC-Klasse oder Stichwörtern des Planers. Widersprechen sich zwei Wege, wird das gemeldet und nicht entschieden. Aus DIN 276 stammen nur die Nummern.',
  },
  normverweise: {
    short: 'Normverweise im LV gegen die eigene Normenliste prüfen',
    long: 'Prüft Verweise auf DIN, DIN EN, VDI und VOB auf Bezeichnung und Ausgabe. Maßstab ist die eigene Normenliste. Normtext wird weder geliefert noch geprüft.',
  },
  'lv-qualitaet': {
    short: 'Struktur, Produkte, Texte und Normen in einem Bericht prüfen',
    long: 'Prüft Struktur, Produktangaben, Texte, Nebenleistungen und Normverweise und fasst alles in einem Bericht zusammen. Was nicht geprüft wurde, steht dabei. Ein Check meldet nur, er ändert nichts.',
  },
  // Retired: not offered any more; a project that has the block keeps it running.
  baustelleneinrichtung: {
    short: 'Wird nicht mehr angeboten: Baustelleneinrichtung im Leistungsfächer eintragen',
    long: 'Wird nicht mehr angeboten: die Baustelleneinrichtung ist meist eine Nebenleistung und wird im Leistungsfächer eingetragen, mit der Menge des Planers. Ein Projekt, das den Baustein hat, behält ihn; er erzeugt weiter Positionen mit der Bauzeit aus dem Terminplan. Fehlende Werte bleiben „Menge fehlt“.',
  },
  geruest: {
    short: 'Wird nicht mehr angeboten: das Gerüst im Leistungsfächer eintragen',
    long: 'Wird nicht mehr angeboten: das Gerüst ist meist eine Nebenleistung und wird im Leistungsfächer eingetragen, mit der Menge des Planers. Ein Projekt, das den Baustein hat, behält ihn; er rechnet weiter Gerüstflächen aus Modell oder Liste. Zuschläge starten leer.',
  },
  stundenlohn: {
    short: 'Wird nicht mehr angeboten: Stundenlohn ist eine normale Position',
    long: 'Wird nicht mehr angeboten: Stundenlohnarbeiten sind normale Positionen, etwa aus dem Leistungsfächer oder von Hand. Ein Projekt, das den Baustein hat, behält ihn; er legt weiter Stundenlohn je Qualifikation an. Leere Werte bleiben leer.',
  },
  'weitere-formate': {
    short: 'Das LV als Tabelle schreiben: Excel, CSV oder Word, nur auf Klick „Schreiben“',
    long: 'Das Format steht in der Einstellung: Excel-LV unbepreist oder bepreist, Mengenermittlung als CSV oder Word-LV. Excel und Word entstehen wie über die Knöpfe der Seite, die CSV wie in der Export-Station. Ein Lauf schreibt nichts; erst „Schreiben“ legt die Datei ab.',
  },
  'pdf-schreiben': {
    short: 'Das LV als PDF schreiben, für Bieter oder bepreist, nur auf Klick',
    long: 'Das Format steht in der Einstellung: Bieter-PDF ohne Preise oder LV-PDF bepreist mit Summen. Es ist derselbe PDF-Exporter wie in der Export-Station. Positionen ohne Preis werden gezählt; ein Lauf schreibt nichts.',
  },
  'austausch-schreiben': {
    short: 'Das LV als lvstudio-lv/1 für Bauablauf-Studio und andere Werkzeuge, auf Klick',
    long: 'Schreibt das LV mit Mengenzeilen je Bauteil, Kostengruppen und Auftragspreisen als lvstudio-lv/1, wie die Kommandozeile „lv-export“. Eine fehlende Menge bleibt „fehlt“. Ein Lauf schreibt nichts; erst „Schreiben“ legt die Datei ab.',
  },
  'bericht-schreiben': {
    short: 'Die Befunde der Prüfungen als CSV oder PDF schreiben, nur auf Klick',
    long: 'Sammelt die Befunde am Eingang in eine Tabelle mit Prüfung, Schwere, OZ, Befund, Hinweis und Belegen und schreibt sie als CSV oder PDF. Was keine Zeile werden kann, wird gezählt und genannt. Ein Lauf schreibt nichts; erst „Schreiben“ legt die Datei ab.',
  },
  'preise-lesen': {
    short: 'Preise aus einem Angebot (X84) oder einer Preisdatenbank lesen',
    long: 'Liest ein Angebot (X84, X82, X86) oder eine eigene Preisdatenbank und gibt die Preise weiter: je Preis OZ, Kurztext, Einheit, EP und Bieter. Ein fehlender Preis bleibt leer. In die Preisdatenbank schreibt der Baustein nichts.',
  },
  'modell-lesen': {
    short: 'Ein IFC-Modell lesen und als Modell weitergeben, ohne Räume zuzuordnen',
    long: 'Liest die IFC-Datei im Baustein und gibt das Modell an BIM-Prüfung, Informationsauswertung, IFC → Tabelle, IFC-Ansicht oder Gerüst weiter. Schema und Anzahl der Objekte stehen im Bericht. Räume liefert weiter der Baustein „BIM / IFC-Raumdaten“.',
  },
  'termine-lesen': {
    short: 'Einen Bauzeitenplan lesen und als Termine weitergeben',
    long: 'Liest den Plan aus Bauablauf-Studio (bauablauf-plan/1) oder einen Bauzeitenplan als xlsx oder CSV und gibt die Datei am Termine-Ausgang weiter; MSPDI ist geplant. Vorgänge, Lose, Statusdatum und Basisplan stehen im Bericht. Ein Vorgang ohne Gewerk oder mit unlesbarem Datum wird genannt, nicht geraten.',
  },
  'ki-winzig': {
    short: 'Geplant: ein kleines Modell im Browser, nichts verlässt den Rechner',
    long: 'Geplant, noch ohne Laufzeit: das Modell soll in der Seite über WebGPU rechnen. Die Gewichte müssten einmal als Datei gewählt werden, denn ein Laden aus dem Netz bräche die Kein-Netz-Regel. Ob ein kleines Modell reicht, misst erst der Eval-Harness.',
  },
  'ki-lokal': {
    short: 'Vorschau: Ollama oder llama.cpp auf diesem Rechner oder im Büronetz',
    long: 'Vorschau: Adapter, Chat und Messung sind gebaut, das Modell läuft auf diesem Rechner oder im Büronetz. Nicht auf allen Rechnern getestet. Die KI schlägt nur vor; jeder Vorschlag wird einzeln bestätigt.',
  },
  'claude-mcp': {
    short: 'Vorschau: Claude nutzt die Befehle über den MCP-Helfer',
    long: 'Vorschau: Claude Desktop oder Claude Code liest das Projekt über die Befehle des MCP-Helfers, mit dem eigenen Abo. Den Rechner verlässt, was Claude über die Befehle liest. Übernommen wird nur, was hier einzeln bestätigt wird.',
  },
  ausgang: {
    short: 'Was dieser Workflow nach außen weitergibt: je Stecker ein Ausgang des Knotens',
    long: 'OUT bestimmt, was ein Workflow nach außen gibt. Ein freier Stecker übernimmt die Datenart vom ersten Kabel und heißt wie sie; der Name lässt sich ändern. Außen am Workflow-Knoten stehen dieselben Stecker als Ausgänge. Er selbst ändert nichts.',
  },
  langdock: {
    short: 'Geplant: Langdock erreicht nur entfernte MCP-Server',
    long: 'Geplant: Langdock rechnet in der Cloud oder auf einem eigenen Server und ruft Projektdaten über die Befehle ab. Langdock erreicht nur MCP-Server über eine Web-Adresse; ein gesicherter Server dafür ist offen. Bis dahin läuft nichts.',
  },
};
