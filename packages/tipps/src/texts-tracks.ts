import type { PhaseKey } from '@lv-studio/stapel';

/**
 * Texts for the Spuren and every step of `ALL_PHASES` (0044 §1). Since `lvprojekt/4` the old LV kinds
 * (Produkte … Lese-LV) are workflows of the LV-Erstellung; their texts say so and never name a phase
 * number of their own.
 *
 * Keyed by phase and by `<phase>/<step>`. The catalogue is generated from
 * `PHASES`; a step without an entry here gets no tip, and the coverage test
 * names it. German, impersonal, saying what a thing does and what it never does.
 */

export interface TipText {
  short: string;
  long: string;
}

export const TRACK_TEXTS: Readonly<Record<PhaseKey, TipText>> = {
  'lv-erstellung': {
    short: 'Ein Graph je Gewerk: jeder Workflow ein Reiter, Daten fließen über Kabel',
    long: 'Die LV-Erstellung eines Gewerks ist ein Graph, jeder Workflow darin ein Reiter. Ein neues Projekt beginnt mit Planung auswerten, Positionen, Mengen, Texte, LV zusammenstellen, Preise und Ausgabe. Was ein Workflow weitergibt, kommt über ein Kabel an; Verbindungen werden vorgeschlagen, nie still gesetzt.',
  },
  grundlagen: {
    short: 'Pläne, Raumlisten, Modelle und Kostenberechnung, die alle anderen lesen',
    long: 'Grundlagen hält, was das Projekt liefert: Pläne, Raumlisten, IFC-Modelle und die Kostenberechnung. Das gilt für das ganze Projekt und speist jedes Gewerk. Ein neuer Planindex meldet, was nachziehen muss; geändert wird dort nichts.',
  },
  produkte: {
    short: 'Workflow der LV-Erstellung: Leitfabrikate festlegen, Produktnamen neutralisieren',
    long: 'Im Workflow Bauteilvorgaben werden Produkte recherchiert, Leitfabrikate mit Kriterien festgelegt und Herstellernamen aus Texten genommen. Ein Name kommt nur ins LV, wenn er ausdrücklich angehakt ist, mit der Gleichwertigkeitsformulierung des Büros. Leitfabrikate gehen über ein Kabel an andere Workflows.',
  },
  vorlagen: {
    short: 'Workflow der LV-Erstellung: Büro- und Fremd-LVs einlesen und vergleichen',
    long: 'Vorhandene LVs dienen als Ausgangspunkt: einlesen, gegenüberstellen und Positionen als übernehmen, prüfen oder verwerfen markieren. Übernommene Positionen kommen ohne Menge und ohne Preis. Das Ergebnis ist eine Positionsliste; die Mengen legt der Workflow Mengen darauf.',
  },
  mengen: {
    short: 'Workflow der LV-Erstellung: Mengen mit Rechenweg je Raum',
    long: 'Im Workflow Mengen werden Raumlisten, Türlisten oder das Modell zu Mengen, und „Mengen zuordnen“ legt sie auf die Positionsliste. Jede Menge behält ihre Räume und ihren Rechenweg. Fehlt ein Wert, bleibt die Menge leer, mit Grund.',
  },
  texte: {
    short: 'Workflow der LV-Erstellung: Vorbemerkungen und Ausführungstexte',
    long: 'Im Workflow Texte entstehen die Vorbemerkungen und die Texte zur Ausführung. Erzeugt werden nur Abschnitte über die eigene Arbeit: Quellen, Regelwerte, Rechenwege. Jeder Lauf erzeugt sie neu, gekennzeichnet als erzeugt.',
  },
  // Retired with its three Bausteine: shown only where a project still has them.
  uebergeordnet: {
    short: 'Wird nicht mehr angeboten: Übergeordnete Positionen, nur in älteren Projekten',
    long: 'Der Workflow Übergeordnete Positionen wird nicht mehr angeboten: Baustelleneinrichtung und Gerüst kommen in den Leistungsfächer, Stundenlohn ist eine normale Position. Ein Projekt, das ihn hat, behält ihn; er liefert weiter einen Titel im LV des Gewerks. Fehlt ein Wert, steht „Menge fehlt“.',
  },
  export: {
    short: 'Workflow der LV-Erstellung: das LV als GAEB, PDF oder Tabelle ausgeben',
    long: 'Der Workflow Ausgabe schreibt das LV als GAEB X83 oder X82, als PDF oder als Tabelle für die AVA. Der GAEB-Export ist gegen das Schema (XSD 3.3 und 3.2) geprüft und in einem AVA-Programm ohne Fehler eingelesen; andere AVA-Programme sind nicht geprüft; Probeimport vor dem Versand ist ratsam. Rückläufe werden je Datei gewählt übernommen, Konflikte nie überschrieben.',
  },
  leselv: {
    short: 'Workflow der LV-Erstellung: Kommentare zum Lese-LV sammeln und einarbeiten',
    long: 'Im Workflow Lese-LV geht das LV zur Durchsicht an Beteiligte; ihre Anmerkungen kommen als PDF-Kommentare oder Tabelle zurück. Jeder Hinweis wird einer OZ zugeordnet, beantwortet und erst nach einer bewussten Entscheidung als eingearbeitet markiert. Das Protokoll hält fest, was wann erledigt wurde.',
  },
  vergabe: {
    short: 'Angebote lesen, im Preisspiegel nebeneinanderstellen, das Auftrags-LV festlegen',
    long: 'Der Workflow Vergabe eines Gewerks gehört zur Phase Vergabe: Angebote (X84) werden gelesen und im Preisspiegel nebeneinandergestellt, ohne Wertung durch das Programm. Wer den Auftrag bekommt, entscheidet der Planer; daraus wird das Auftrags-LV, mit dem die Abrechnung arbeitet.',
  },
  bau: {
    short: 'Auftrag, Aufmaß, Nachträge und Rechnungen eines Gewerks',
    long: 'Der Workflow Abrechnung eines Gewerks gehört zur Phase Bau: das Auftrags-LV, Aufmaße aus DA11, Excel oder von Hand, Nachträge und die Rechnungsprüfung. Prüfungen melden; was gilt, entscheidet der Planer mit Grund. Das LV bleibt, wie es ausgeschrieben wurde.',
  },
  offen: {
    short: 'Notizen, Konflikte und Fragen aus allen Workflows an einer Stelle',
    long: 'Offene Punkte sammelt Notizen, Konflikte und Programm-Hinweise aus allen Workflows, ohne Doppelte. Ein Zwischenstand ist eine eingefrorene Liste, die sich als Tabelle verschicken lässt. Antworten kommen über Kennung, Nummer oder OZ zurück; nicht eindeutig zugeordnete Zeilen werden gemeldet, nie geraten.',
  },
};

export const STEP_TEXTS: Readonly<Record<string, TipText>> = {
  'grundlagen/plaene': {
    short: 'Pläne mit Nummer, Index und Stand im Grundlagenregister führen',
    long: 'Jeder Plan steht mit Plannummer, Index, Stand und Prüfvermerk im Grundlagenregister. Ein höherer Index macht den alten überholt und meldet die Workflows, die nachziehen müssen. Vektor-PDFs lassen sich als Plan ansehen und für Mengen nutzen.',
  },
  'grundlagen/raumliste': {
    short: 'Raumliste aus Tabelle, Raumbuch oder IFC-Modell einlesen',
    long: 'Die Raumliste kommt aus einer Tabelle, einem Raumbuch oder dem IFC-Modell. Spalten werden mit einer Güte erkannt und lassen sich von Hand korrigieren; ein Zuordnungsprofil merkt sich die Wahl. Ein Raum ohne lichte Höhe wird mit Grund übersprungen.',
  },
  'grundlagen/kostenberechnung': {
    short: 'Kostenberechnung mit Kostengruppen nach DIN 276 einlesen',
    long: 'Kostengruppen und Beträge kommen aus Excel oder CSV. Summen werden nachgerechnet und Abweichungen gemeldet, nie korrigiert. Die Kostenberechnung ist später der Maßstab für den Kostenabgleich in der LV-Erstellung.',
  },
  'produkte/recherche': {
    short: 'Produkte in der Produktmatrix gegen die Kriterien stellen',
    long: 'Die Recherche stellt Kandidaten in der Produktmatrix gegen die Kriterien des Gewerks. Jede Zelle sagt erfüllt, nicht erfüllt oder unklar, mit Wert und Fundstelle. Ein fehlender Wert ist unklar, nie „nicht erfüllt“.',
  },
  'produkte/leitfabrikate': {
    short: 'Leitfabrikate je Gewerk mit Kriterien aus einer Liste übernehmen',
    long: 'Die Leitfabrikat-Liste nennt je Gewerk Produkt, Kriterien und ob der Name ausgeschrieben werden soll. Ein Leitfabrikat ohne Kriterien ist ein Name, den niemand prüfen kann, und wird gemeldet. Die Liste fließt in Texte und in den Produktcheck.',
  },
  'produkte/neutralisieren': {
    short: 'Fabrikat- und Markennamen im LV finden; Neutralisieren nimmt sie heraus',
    long: 'Der Produktcheck meldet Fabrikat- und Markennamen im LV und ein fehlendes „gleichwertig“; er ändert nichts. Neutralisieren entfernt Fabrikat- und Markennamen aus einem Text und lässt die Kennwerte stehen. Ein angehakter Name bleibt, mit der Gleichwertigkeitsformulierung des Büros, und zwar nur einmal. Ein entfernter Name ohne Kriterien dahinter wird gezählt und gemeldet.',
  },
  'vorlagen/import': {
    short: 'Büro-LV, Fremd-LV oder GAEB-Datei als Vorlage einlesen',
    long: 'Vorlagen kommen als GAEB-Datei, als Tabelle oder aus der eigenen Vorlagenbibliothek. Positionen werden ohne Menge und ohne Preis übernommen. GAEB 90 und GAEB 2000 werden erkannt und abgelehnt, weil ihre Spezifikation nicht frei verfügbar ist.',
  },
  'vorlagen/vergleich': {
    short: 'Zwei LVs gegenüberstellen: gleich, geändert, nur links, nur rechts',
    long: 'Der Vergleich stellt zwei LVs Position für Position nebeneinander. Er berichtet nur und ändert keines der beiden. So zeigt sich, was eine Vorlage anders macht als das eigene LV.',
  },
  'vorlagen/gliederung': {
    short: 'Titel und OZ-Maske für das LV des Gewerks festlegen',
    long: 'Die Gliederung legt Titel, Reihenfolge und OZ-Maske fest. LV-Morph zeigt jede Umstellung erst als Vorschau und übernimmt sie als einen einzigen Rückgängig-Schritt. Feste OZ bleiben beim Neu-Nummerieren stehen.',
  },
  'mengen/quellen': {
    short: 'Welche Dateien die Mengen speisen, mit Datei-ID und Stand',
    long: 'Quellen nennt jede Datei, aus der Mengen kommen, mit Datei-ID und Zeitpunkt des Einlesens. Kommt eine neue Fassung, rechnet das LV neu und zeigt die Änderungen. Werte von Hand bleiben dabei erhalten; weicht die Quelle ab, entsteht ein Konflikt.',
  },
  'mengen/quellwerte': {
    short: 'Neue Werte aus der Quelle prüfen und bestätigen',
    long: 'Nach einer neuen Fassung der Quelle sind geänderte Werte markiert. Hier werden sie einzeln oder gesammelt bestätigt. Steht ein Wert von Hand gegen die neue Quelle, entscheidet der Planer den Konflikt; überschrieben wird nichts.',
  },
  'mengen/mengen': {
    short: 'Das LV mit Menge, Rechenweg und Quelle je Position',
    long: 'Hier steht das LV des Gewerks mit allen Positionen. Ein Klick auf die OZ zeigt Rechenweg, beteiligte Räume und Werte von Hand. Eine Menge ohne Grundlage bleibt leer und nennt den Grund.',
  },
  'mengen/schaetzpreise': {
    short: 'Preisvorschläge aus eigenen Vergaben, gesetzt erst nach Bestätigung',
    long: 'Schätzpreise schlagen Einheitspreise aus eigenen Vergaben und Preislisten vor. Ein Vorschlag ist kein Preis: übernommen wird erst nach Bestätigung, als Wert von Hand mit Grund. Eine Position ohne Preis bleibt leer.',
  },
  'mengen/abgleich-kb': {
    short: 'LV-Summen gegen die Kostenberechnung je Kostengruppe',
    long: 'Der Abgleich stellt die LV-Summen der Kostenberechnung je Kostengruppe und Gewerk gegenüber. Positionen ohne Preis werden gezählt. Der Abgleich berichtet nur und ändert keinen Preis.',
  },
  'texte/vorbemerkungen': {
    short: 'Vorbemerkungen aus eigenen Textbausteinen und erzeugten Abschnitten',
    long: 'Vorbemerkungen werden aus eigenen Textbausteinen mit Platzhaltern zusammengesetzt und Titeln zugeordnet. Ein Platzhalter ohne Wert lässt seine ganze Zeile weg und meldet sie. Die Checkliste nennt Normverweise, aber keinen Normtext.',
  },
  'texte/ausfuehrung': {
    short: 'Ausführungstexte der Positionen bearbeiten und prüfen',
    long: 'Hier werden die Langtexte zur Ausführung bearbeitet. Normverweise lassen sich gegen die eigene Normenliste prüfen, mit Bezeichnung und Ausgabe. Die Qualitätsprüfung meldet Auffälligkeiten, ändert aber keinen Text.',
  },
  'uebergeordnet/baustelleneinrichtung': {
    short: 'Nur in älteren Projekten: Baustelleneinrichtung, Bauzeit aus dem Terminplan',
    long: 'Der Baustein wird nicht mehr angeboten; neu kommt die Baustelleneinrichtung in den Leistungsfächer. Wo er im Projekt steht, liest er die Bauzeit aus dem Terminplan; Container, Bauzaun und Vorhaltedauer brauchen Werte des Planers. Fehlt ein Wert, steht „Menge fehlt“ statt einer Zahl.',
  },
  'uebergeordnet/geruest': {
    short: 'Nur in älteren Projekten: Gerüstflächen aus Modell oder Liste',
    long: 'Der Baustein wird nicht mehr angeboten; neu kommt das Gerüst in den Leistungsfächer. Wo er im Projekt steht, kommen Gerüstflächen aus den erklärten Mengen der Außenwände oder aus einer Liste. Zuschläge sind Werte des Planers und starten leer.',
  },
  'uebergeordnet/planung': {
    short: 'Nur in älteren Projekten: Planungs- und Stundenlohnleistungen',
    long: 'Der Baustein wird nicht mehr angeboten; Stundenlohnarbeiten sind normale Positionen. Wo er im Projekt steht, legt er Stundenlohn je Qualifikation an, dazu Planungsleistungen und Zulagen. Stunden und Sätze sind Werte des Planers.',
  },
  'export/x83': {
    short: 'Das LV als GAEB X83/X82 schreiben: XSD 3.3/3.2 geprüft, in keiner AVA getestet',
    long: 'Der Export schreibt das LV als GAEB-Datei X83 oder X82. Der Exporter ist gegen das Schema (XSD 3.3 und 3.2) geprüft und in einem AVA-Programm ohne Fehler eingelesen; andere AVA-Programme sind nicht geprüft. Vor dem Versand ist ein Probeimport in die AVA ratsam.',
  },
  'export/ava': {
    short: 'Übergabe an die AVA: das LV als GAEB-Datei hin und zurück',
    long: 'In Version 0.1 laufen Vergabe und Angebotswertung noch in der AVA-Software des Büros; abrechnen lässt sich dort oder im Werkzeug „Abrechnung“. LV-Studio übergibt das LV als GAEB-Datei und liest Rückläufe wieder ein. Der GAEB-Export ist gegen das Schema (XSD 3.3 und 3.2) geprüft, aber noch in keine AVA importiert. Der Preisspiegel stellt Angebote nebeneinander, ohne Wertung und ohne Rangfolge.',
  },
  'export/rueckimport': {
    short: 'Rückläufe X82, X84 oder X86 einlesen und abgleichen',
    long: 'Der Rückimport liest X82, X84 oder X86 und gleicht sie mit dem eigenen LV ab. Was übernommen wird, wird je Datei gewählt. Ein Konflikt mit einem Wert von Hand wird gemeldet und nie überschrieben.',
  },
  'leselv/kommentare': {
    short: 'Anmerkungen aus PDF oder Anmerkungsliste lesen und der OZ zuordnen',
    long: 'Kommentare kommen aus einem kommentierten PDF oder einer Anmerkungsliste als CSV oder xlsx. Jeder Kommentar wird der OZ zugeordnet, auf die er sich bezieht. Was sich nicht eindeutig zuordnen lässt, wird gemeldet.',
  },
  'leselv/tabelle': {
    short: 'Hinweistabelle mit Nummer, OZ, Hinweis, Antwort und Status',
    long: 'Die Hinweistabelle führt jeden Kommentar mit Nummer, OZ, Hinweis, Antwort und Status. Die Tabelle lässt sich als xlsx mit Kennung ausgeben und ausgefüllt wieder einlesen. Die Kennung sorgt dafür, dass beim Einlesen keine Spalte geraten wird.',
  },
  'leselv/eingearbeitet': {
    short: 'Hinweis ins LV einarbeiten und bewusst als erledigt markieren',
    long: 'Für jeden offenen Hinweis zeigt Einarbeiten die Zielposition im LV. Als erledigt markieren ist eine bewusste Handlung und steht im Protokoll. Ein Hinweis wird nie von selbst erledigt.',
  },
  'vergabe/angebote': {
    short: 'Angebote der Bieter als X84 lesen',
    long: 'Jedes Angebot kommt als GAEB X84 und wird dem eigenen LV zugeordnet. Eine umnummerierte Position wird über den Kurztext gefunden und nur vorgeschlagen; sie zählt erst nach „bestätigen“. Ein fehlender Preis bleibt leer.',
  },
  'vergabe/preisspiegel': {
    short: 'Angebote nebeneinander, mit Schätzpreis und Abweichung, ohne Wertung',
    long: 'Der Preisspiegel stellt die Angebote je Position nebeneinander, mit Schätzpreis, Min · Median · Max und Abweichung je Bieter. Ein Angebot mit fehlenden Preisen wird nicht gereiht und sagt warum. Nichts davon wird ins LV geschrieben.',
  },
  'vergabe/auftrag': {
    short: 'Den Auftrag festlegen und an die Abrechnung weitergeben',
    long: 'Wer den Auftrag bekommt, entscheidet der Planer. Aus dem gewählten Angebot im Preisspiegel wird der Auftrag mit Einheitspreisen und Auftragnehmer; er geht an den Workflow Abrechnung des Gewerks und wird dort übernommen, nie still ersetzt. Das ausgeschriebene LV bleibt unverändert.',
  },
  'bau/auftrag': {
    short: 'Das Auftrags-LV, gegen das abgerechnet wird',
    long: 'Die Abrechnung prüft Aufmaße, Nachträge und Rechnungen gegen das Auftrags-LV: Positionen, Mengen und Einheitspreise des Auftrags. Es kommt aus der Vergabe (übernehmen) oder als X86. Ohne Auftrags-LV wird nichts geprüft, und das wird gesagt.',
  },
  'bau/aufmass': {
    short: 'Aufmaße aus DA11, Excel oder von Hand, gegen den Vertrag geprüft',
    long: 'Aufmaße kommen als DA11 (REB 23.003), als Tabelle oder von Hand. Die Aufmaßprüfung meldet Positionen außerhalb des Vertrags und Mengen außerhalb des eingestellten Bandes; was gilt, entscheidet der Planer mit Grund.',
  },
  'bau/nachtraege': {
    short: 'Nachträge mit Status und Prüfung',
    long: 'Ein Nachtrag hat einen Status von angemeldet bis beauftragt und wird gegen den Vertrag geprüft. Die Prüfung meldet, sie entscheidet nicht. Beauftragte Nachträge zählen in der Rechnungsprüfung mit.',
  },
  'bau/rechnungen': {
    short: 'Rechnungen kumuliert prüfen, Kostenverfolgung über alle Vergaben',
    long: 'Jede Abschlagsrechnung wird kumuliert gegen Aufmaß, Vertrag und Nachträge geprüft. Die Kostenverfolgung fasst alle Vergaben des Projekts zusammen und lässt sich als Excel oder PDF ausgeben.',
  },
  'offen/sammeln': {
    short: 'Notizen, Konflikte und Hinweise aus allen Workflows zusammentragen',
    long: 'Sammeln holt Notizen der Workflows, Konflikte aus dem LV und Programm-Hinweise in eine Liste. Jeder Punkt kommt nur einmal, auch wenn er mehrfach gemeldet wird. Eigene Hinweise sind Ratschläge und werden nicht gesammelt.',
  },
  'offen/zwischenstand': {
    short: 'Die Liste der offenen Punkte einfrieren, um sie zu verschicken',
    long: 'Ein Zwischenstand ist eine eingefrorene Kopie der offenen Punkte. Er lässt sich als Tabelle verschicken und bleibt unverändert, auch wenn das Projekt weiterläuft. Antworten beziehen sich auf diesen Stand.',
  },
  'offen/antworten': {
    short: 'Antworten über Kennung, Nummer oder OZ zurückholen',
    long: 'Antworten kommen über die Kennung zurück, sonst über die Nummer, zuletzt über die OZ. Über die OZ nur dann, wenn genau ein Punkt sie trägt. Mehrdeutige und nicht zugeordnete Zeilen werden gemeldet, nie geraten.',
  },
  'offen/einarbeiten': {
    short: 'Beantwortete Punkte im zuständigen Workflow einarbeiten und abhaken',
    long: 'Ein beantworteter Punkt wird im zuständigen Workflow eingearbeitet und dann abgehakt. Abhaken ist eine eigene Handlung und steht im Protokoll. Die Antwort bleibt am Punkt erhalten.',
  },
};
