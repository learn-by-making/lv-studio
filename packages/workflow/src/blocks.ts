import type { BlockDefinition } from './catalogue.js';

/**
 * Blocks added on 21 Oct 2026 (decision 0024), spread into `BLOCKS`.
 *
 * Three groups:
 *
 * 1. **Working blocks on code that exists** — the BIM checks
 *    (`modules/bim-pruefung`) and the converters (`packages/wandler`). A block
 *    that reads a model or a file **holds** it, like the room list holds its
 *    spreadsheet; the file is shown at the block's edge through `files`. Since
 *    0058 an IFC file port is also connectable (`kind: 'model'`): the model
 *    the BIM block holds can be wired in, and without a wire the block reads
 *    its own.
 * 2. **The module blocks of 0029 and 0040** — the v16 module list, planned in
 *    0024 and runnable since (decision 0040 made the last twelve and the
 *    Vergabeterminplan run; its plan is the block's result, taken into the
 *    project-wide Terminplan by the planner). „Textbausteine" is not among
 *    them: the Vorbemerkungen block already composes the own text blocks.
 */
export const NEW_BLOCKS: readonly BlockDefinition[] = [
  /* ------------------------------------------------------------ working */
  {
    id: 'bim-pruefung',
    name: 'BIM-Prüfung',
    description:
      'Das IFC-Modell gegen einen Regelsatz oder eine IDS-Datei prüfen — berichtet, ändert nie',
    maturity: 'experimental',
    available: true,
    icon: 'checkc',
    phase: 'grundlagen',
    // One block for both: an IDS file is read into a Regelsatz (`idsLesen`)
    // and checked by the same `pruefen()`. Two blocks would be two places
    // that can disagree about what a check is.
    inputs: [],
    outputs: ['findings'],
    files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
    steps: ['Modell', 'Regelsatz', 'Prüfung', 'Befunde'],
    contains: [
      'Regelvorlagen: Eigenschaft, Werte, Räume, Konsistenz, Klassifikation, Maße',
      'Regelsatz je Workflow als Datei, oder IDS 1.0 (Teilmenge)',
      'Genaue Zahlen mit Messart, nie gerundete',
      'Status je Befund, BCF-Export',
    ],
  },
  {
    id: 'informationsauswertung',
    name: 'Informationsauswertung (ITO)',
    description: 'Elemente einer IFC-Klasse als Liste, mit Gruppierungsvorschlag für „Listen → LV"',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'mengen',
    inputs: [],
    outputs: ['list'],
    files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
    steps: ['Modell', 'Klasse', 'Spalten', 'Liste'],
    contains: [
      'Dieselbe Elementliste wie im BIM-Baustein (elementTable)',
      'Auswahl nur über selectElements, unklare gezählt',
      'Gruppierung als Vorschlag, mit Anzahl und genauen Summen',
    ],
  },
  {
    id: 'modellvergleich',
    name: 'Modellvergleich',
    description: 'Zwei Stände eines IFC-Modells nach GlobalId vergleichen: neu, entfernt, geändert',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'grundlagen',
    inputs: [],
    outputs: ['findings'],
    files: {
      // Two model inputs (0058 4b): two BIM blocks wired in, each with its state. Which one is
      // the earlier is still the planner's to say in the block (config `vorher` / `nachher`).
      inputs: [
        { label: 'IFC vorher', format: 'ifc', kind: 'model' },
        { label: 'IFC neu', format: 'ifc', kind: 'model' },
      ],
      outputs: [],
    },
    steps: ['Stände', 'Vergleich', 'Befunde'],
    contains: [
      'Abgleich über die GlobalId',
      'Geänderte Werte mit vorher und nachher',
      'Ungültige GlobalIds werden genannt',
    ],
  },
  {
    id: 'gaeb-tabelle',
    // The id stays for saved workflows; since 0058 Nr. 3 (05.11.2026) the block gives the LV it
    // read, not a table. A table out of a GAEB file is the Wandler's (`nach: tabelle`). Since 4g it
    // is the LV's Eingabe-Baustein „LV lesen“: X81–X83 through the GAEB reader, X84/X86 through the
    // adapter of the AVA-Rückimport (the same two readers as the Referenz-LVs).
    name: 'LV lesen',
    description:
      'Ein LV aus GAEB lesen (X81, X82, X83; X84 und X86 mit Prüfhinweis) und als LV weitergeben, fehlende Mengen bleiben leer',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'vorlagen',
    inputs: [],
    outputs: ['lv'],
    // The GAEB file goes on as it came (0058 4b): from a wire before the held file, to a block behind.
    files: {
      inputs: [{ label: 'X81–X86', format: 'gaeb', kind: 'gaeb' }],
      outputs: [{ label: 'GAEB', format: 'gaeb', kind: 'gaeb' }],
    },
    contains: [
      'OZ, Titel, Kurz- und Langtext, Menge, Einheit, EP, GP',
      'X84/X86 über den Leser des AVA-Rückimports, mit dem Hinweis „Ergebnis prüfen“',
      'lvstudio-lv/1, GAEB 90 und GAEB 2000 werden mit Grund abgelehnt',
      'Wird nie von selbst das LV des Projekts',
    ],
  },
  {
    // The GAEB Ausgabe-Baustein. The id stays for saved workflows: it was once
    // „Tabelle → GAEB“ with a list input only; a list still goes in, and now an LV as well.
    id: 'tabelle-gaeb',
    name: 'GAEB schreiben',
    description:
      'Ein LV oder eine Liste als GAEB-Datei schreiben (X81, X82, X83) — mit dem Exporter der Export-Station, nur auf Klick „Schreiben“',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'export',
    inputs: ['lv', 'list'],
    outputs: [],
    // A file written from a list also goes on a wire (0058 4b), into a block that reads GAEB.
    files: { inputs: [], outputs: [{ label: 'X81/X82/X83', format: 'gaeb', kind: 'gaeb' }] },
    contains: [
      'Format in der Einstellung: X81, X82, X83; X84, X86 und DA11 geplant',
      'Aus dem LV: derselbe Exporter wie die Export-Station, gleiche Datei',
      'Aus einer Liste: Spalten nach festen Synonymen, ausgelassene Zeilen mit Zeilennummer',
      'Schreibt nur auf Klick, nie im Hintergrund',
      'Gegen XSD 3.3 und 3.2 geprüft, in keiner AVA getestet — steht in jedem Bericht',
    ],
  },
  {
    id: 'ifc-tabelle',
    name: 'IFC → Tabelle',
    description:
      'Räume oder eine Elementklasse aus dem Modell als Tabelle, jeder Wert mit Herkunft',
    maturity: 'experimental',
    available: true,
    icon: 'cube',
    phase: 'grundlagen',
    inputs: [],
    outputs: ['list'],
    files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
    contains: ['Räume mit Fläche, Höhe, Umfang und Herkunft', 'Eine Tabelle je IFC-Klasse'],
  },
  {
    id: 'excel-tabelle',
    name: 'Excel → Tabelle',
    description:
      'Ein Blatt aus xlsx oder CSV als Tabelle; verbundene Zellen werden gemeldet, nicht gefüllt',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'grundlagen',
    inputs: [],
    outputs: ['list'],
    files: { inputs: [{ label: 'xlsx/csv', format: 'liste' }], outputs: [] },
    contains: ['Kopfzeile erkannt, Zeilen darüber gemeldet', 'Nur eindeutige Zahlen werden Zahlen'],
  },
  {
    id: 'wandler',
    name: 'Wandler',
    description:
      'Eine Datei von einem Format ins andere: Excel, CSV, PDF, GAEB, Word, IFC, LV-Studio-JSON, Text — was nicht geht, sagt der Baustein mit Grund',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'export',
    // The table can also come on the wire (config `von: 'tabelle'`); the file
    // the block writes goes to the app's download place, the table it passed
    // through goes out on `list`, so a chain can continue from any format.
    inputs: ['list'],
    outputs: ['list'],
    files: {
      inputs: [{ label: 'xlsx/csv/pdf/X8x/docx/ifc/gbn', format: 'liste' }],
      outputs: [{ label: 'Zielformat', format: 'liste' }],
    },
    steps: ['Von', 'Nach', 'Bericht'],
    contains: [
      'Konfiguration: von und nach (xlsx, csv, pdf, gaeb, docx, ifc, json, txt; von auch „tabelle“)',
      'Jede Umwandlung als Kette über Tabelle oder LV, Berichte aller Schritte hintereinander',
      'PDF-LV lesen aus dem Seitentext; Scans werden abgelehnt (keine OCR)',
      'Welche Paare gehen: KONVERTIERUNGEN (@lv-studio/wandler/drehscheibe)',
    ],
  },

  /* ----------------------------------- working since decision 0029 */
  // Grundlagen
  {
    id: 'kostenberechnung-lesen',
    name: 'Kostenberechnung lesen',
    description:
      'Kostengruppen (nur die Nummern nach DIN 276) und Beträge aus Excel oder CSV lesen; Summen werden geprüft, nie korrigiert',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'grundlagen',
    inputs: [],
    outputs: ['costs'],
    files: { inputs: [{ label: 'xlsx/csv', format: 'liste' }], outputs: [] },
    steps: ['Datei', 'Spalten', 'Summen', 'Kostenrahmen'],
    contains: [
      'KG-Namen nur aus der Datei, keine mitgelieferte Liste',
      'Summenzeilen geprüft: Widerspruch ist ein Befund',
      'Zeile ohne Betrag bleibt leer',
    ],
  },
  // Produkte
  {
    id: 'herstellertexte',
    name: 'Herstellertexte importieren',
    description:
      'Ausschreibungstexte von Herstellern lesen: Namen mit Grund, Kennwerte mit Fundstelle — als Text, nicht als Fabrikatsvorgabe',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'produkte',
    inputs: [],
    outputs: ['text'],
    files: { inputs: [{ label: 'Text', format: 'dokument' }], outputs: [] },
    contains: ['Mehrere Texte je Baustein', 'Farbe und Verbrauch sind keine Kriterien'],
  },
  {
    id: 'leitfabrikat-liste',
    name: 'Leitfabrikat-Liste',
    description: 'Produkte je Gewerk mit Kriterien und „Name ausschreiben“ aus einer Excel-Liste',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'produkte',
    inputs: [],
    outputs: ['products'],
    files: { inputs: [{ label: 'xlsx', format: 'liste' }], outputs: [] },
    contains: ['Zeilen ohne Kriterien werden gemeldet', 'Leeres „Name ausschreiben“ heißt: nicht'],
  },
  {
    id: 'neutralisieren',
    name: 'Neutralisieren',
    description:
      'Text rein, Text raus: Fabrikat- und Markennamen entfernen, ein angehakter Name bleibt mit der Gleichwertigkeitsformulierung des Büros',
    maturity: 'experimental',
    available: true,
    icon: 'filter',
    phase: 'produkte',
    // The Leitfabrikat list on `list` names what is a name and offers its criteria.
    inputs: ['text', 'products'],
    outputs: ['text'],
    steps: ['Namen', 'Haken', 'Vorschlag'],
    contains: [
      'Haken je Name in der Baustein-Einstellung',
      'Gleichwertig-Formulierung ist Projekteinstellung, leer gemeldet',
      'Name ohne Kriterien wird gemeldet',
    ],
  },
  // Vorlagen
  {
    id: 'lv-vergleich',
    name: 'LV-Vergleich',
    description:
      'Zwei LVs gegenüberstellen — Büro-LV, Fremd-LV oder das eigene: gleich, geändert, nur links, nur rechts',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'vorlagen',
    inputs: ['lv'],
    outputs: ['findings'],
    files: {
      inputs: [
        { label: 'GAEB links', format: 'gaeb', kind: 'gaeb' },
        { label: 'GAEB rechts', format: 'gaeb', kind: 'gaeb' },
      ],
      outputs: [],
    },
    contains: [
      'Zuordnung über OZ, dann über den Kurztext',
      'Schwellen vorbelegt, vom Planer zu bestätigen',
      'Fehlende Mengen bleiben leer',
    ],
  },
  {
    id: 'uebernehmen-bewerten',
    name: 'Übernehmen und bewerten',
    description:
      'Positionen aus Vorlagen markieren (übernehmen, prüfen, verwerfen) und als Gliederung vorschlagen — Mengen bleiben offen',
    maturity: 'experimental',
    available: true,
    icon: 'tree',
    phase: 'vorlagen',
    // An LV read elsewhere („GAEB → LV“) can be wired in.
    inputs: ['lv'],
    outputs: ['positions'],
    files: { inputs: [{ label: 'GAEB', format: 'gaeb' }], outputs: [] },
    contains: [
      'Auswahl in der Baustein-Einstellung',
      'Produktnamen werden neutralisiert oder zurückgehalten',
      'Mögliche Doppelungen gemeldet, nicht zusammengeführt',
    ],
  },
  {
    id: 'positionen-aus-datei',
    name: 'Positionen aus Datei',
    description:
      'Positionen samt Mengenzeilen je Bauteil aus einem anderen Werkzeug übernehmen (lvstudio-positionen/1, z. B. bauablauf-4d) — durch den normalen Abgleich, Handwerte und Sperren bleiben',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'mengen',
    inputs: [],
    outputs: ['positions'],
    files: { inputs: [{ label: 'Positionsdatei', format: 'liste' }], outputs: [] },
    contains: [
      'Mengenzeilen mit Bauteil-ID, Bauabschnitt und Merkmalen',
      'Fehlerhafte Positionen werden mit Nummer und Grund genannt, die übrigen übernommen',
      'Fehlende Menge bleibt „Menge fehlt“',
      'Abweichende Summe der Mengenzeilen wird gemeldet, nicht korrigiert',
    ],
  },
  {
    // Kern als Baukasten: the calculated quantities onto the Positionsliste.
    id: 'assign-quantities',
    name: 'Mengen zuordnen',
    description:
      'Gerechnete Mengen auf die Positionsliste legen — nur über die Zuordnung oder denselben Schlüssel, nie geraten; Position ohne Menge bleibt leer, Menge ohne Position wird Befund',
    maturity: 'experimental',
    available: true,
    icon: 'tree',
    phase: 'mengen',
    inputs: ['lv', 'positions'],
    inputLabels: { lv: 'Positionsliste' },
    outputs: ['lv', 'findings'],
    contains: [
      'Positionsliste am Eingang LV, gerechnete Positionen am Eingang Positionen',
      'Zuordnung je Position in der Baustein-Einstellung, sonst gleicher Schlüssel',
      'Räume und Rechenweg werden mitgenommen',
      'Andere Einheit wird nicht übernommen und gemeldet',
    ],
  },
  // Mengen & Preise
  {
    id: 'schaetzpreise',
    name: 'Schätzpreise',
    description:
      'Preisvorschläge aus eigenen Vergaben und Preislisten — ein Vorschlag, kein gesetzter Preis: übernommen wird erst nach Bestätigung, als manueller EP mit Grund',
    maturity: 'experimental',
    available: true,
    icon: 'sigma',
    phase: 'mengen',
    inputs: ['lv'],
    // The LV (part) on the way, with only its empty prices filled.
    outputs: ['prices', 'lv'],
    outputLabels: { lv: 'LV mit Preisen' },
    files: { inputs: [{ label: 'Preisbasis xlsx/GAEB', format: 'liste' }], outputs: [] },
    contains: [
      'Andere Einheit passt nie',
      'Mehrere Ansätze: Median, Grund nennt alle Quellen',
      'Indexfaktor nur vom Planer',
    ],
  },
  {
    id: 'kostenabgleich',
    name: 'Kostenabgleich',
    description:
      'LV-Summen gegen die Kostenberechnung je Kostengruppe und Gewerk — berichtet; Positionen ohne Preis werden gezählt, nie mit 0 gerechnet',
    maturity: 'experimental',
    available: true,
    icon: 'checkc',
    phase: 'mengen',
    inputs: ['lv', 'costs'],
    outputs: ['findings'],
    contains: [
      'Toleranz ±10 % vorbelegt',
      'Zuordnung Gewerk/KG als Vorschlag, gezählt',
    ],
  },
  // Export
  {
    id: 'ava-rueckimport',
    name: 'AVA-Rückimport',
    description:
      'X82/X84/X86 lesen und gegen das eigene LV abgleichen — was übernommen wird, wird je Datei gewählt; Konflikte werden nie überschrieben',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'export',
    inputs: ['lv'],
    outputs: ['findings'],
    files: { inputs: [{ label: 'X82/X84/X86', format: 'gaeb', kind: 'gaeb' }], outputs: [] },
    contains: [
      'Voreinstellung: nur Preise',
      'Übernahme als manueller Wert mit Grund „Rückimport …“',
      'eigener GAEB-Leser, an Dateien aus einem AVA-Programm geprüft — Ergebnis prüfen',
    ],
  },
  {
    id: 'preisspiegel',
    name: 'Preisspiegel',
    description:
      'Mehrere Angebote (X84) je Position nebeneinander: min, Median, max, Abweichung vom Schätzpreis — ohne Wertung, ohne Rangfolge',
    maturity: 'experimental',
    available: true,
    icon: 'sigma',
    // Phase Vergabe since 0058 D5; a block already in an Export Spur stays there and runs.
    phase: 'vergabe',
    inputs: ['lv'],
    // Prices (PRS) since 0058 Nr. 3: the Preisspiegel is what hands the offers' prices on.
    outputs: ['prices'],
    files: { inputs: [{ label: 'X84 je Bieter', format: 'gaeb', kind: 'gaeb' }], outputs: [] },
    contains: ['Summen zu den eigenen Mengen', 'Bietername vom Planer'],
  },
  {
    id: 'preisdatenbank-uebernehmen',
    name: 'In Preisdatenbank übernehmen',
    description:
      'Die Preise eines Preisspiegels in die eigene Preisdatenbank: je Preis Bieter, Angebotsdatum und Vergabe, wie angeboten (nicht indexiert) — nur auf Klick „Übernehmen“',
    maturity: 'experimental',
    available: true,
    icon: 'sigma',
    phase: 'vergabe',
    inputs: ['prices'],
    outputs: [],
    files: { inputs: [], outputs: [] },
    contains: [
      'Schreibt nur auf Klick, nie im Hintergrund',
      'Gleiche Vergabe und gleicher Bieter: gemeldet, nicht doppelt',
      'Fehlendes Angebotsdatum: gemeldet, nicht geraten',
      'Indexiert wird beim Lesen, über die Indexkette',
    ],
  },
  // Lese-LV
  {
    id: 'pdf-kommentare',
    name: 'PDF-Kommentare lesen',
    description:
      'Anmerkungen aus einem PDF oder einer Anmerkungsliste (CSV/xlsx) lesen und der OZ zuordnen',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'leselv',
    inputs: [],
    outputs: ['notes'],
    files: { inputs: [{ label: 'PDF/CSV', format: 'pdf', kind: 'pdf' }], outputs: [] },
    contains: ['OZ aus dem Seitentext ist „zu prüfen“', 'Verschlüsselte PDFs werden abgelehnt'],
  },
  {
    id: 'hinweistabelle',
    name: 'Hinweistabelle',
    description: 'Kommentare als Tabelle: Nr, OZ, Hinweis, Antwort, Status — als xlsx mit Kennung',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    phase: 'leselv',
    inputs: ['notes'],
    outputs: ['notes'],
    files: { inputs: [], outputs: [{ label: 'xlsx', format: 'liste' }] },
    contains: ['Bestehende Zeilen behalten Nr, Antwort, Status', 'Antworten zurück per Nr'],
  },
  {
    id: 'einarbeiten',
    name: 'Einarbeiten',
    description:
      'Vom Hinweis zur Position: je offenem Hinweis das Ziel im LV; als erledigt markieren schreibt ins Protokoll',
    maturity: 'experimental',
    available: true,
    icon: 'checkc',
    phase: 'leselv',
    inputs: ['notes', 'lv'],
    outputs: ['findings'],
    contains: ['Ziel ohne Position wird genannt', 'Erledigt nur durch den Planer'],
  },

  /* ----------------------------------- working since decision 0040 */
  // Grundlagen
  {
    id: 'grundlagenregister',
    name: 'Grundlagenregister',
    description:
      'Liste aller Pläne und Dokumente mit Plannummer, Index, Stand und Prüfvermerk — ein höherer Index macht den alten überholt und meldet, wer nachziehen muss',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'grundlagen',
    inputs: [],
    outputs: ['register'],
    // Hands its PDFs on (0058 4b), like the BIM block its model.
    files: {
      inputs: [{ label: 'Pläne, Dokumente', format: 'pdf' }],
      outputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }],
    },
    steps: ['Dateien', 'Register', 'Planliste', 'Export'],
    contains: [
      'Plannummer und Index nur über Regeln, sonst leer',
      'Gleiche Datei-ID = dieselbe Datei',
      'Nichts wird gelöscht: „überholt“ ist ein Zustand',
      'Ergänzungen (z. B. aus der Post) werden angehängt, nie überschrieben',
    ],
  },
  {
    id: 'plan-ansicht-pdf',
    name: 'Plan-Ansicht PDF',
    description:
      'Einen Vektor-PDF-Plan als Zeichenmodell lesen (Linien, Texte, Blöcke) — was nicht ausgewertet wird, wird gezählt und genannt',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'grundlagen',
    inputs: [],
    outputs: [],
    files: { inputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }], outputs: [] },
    contains: [
      'Pfade, Texte, Blöcke im Nutzerkoordinatensystem',
      'Rasterbilder: „nicht messbar“',
      'Clipping wird nicht angewendet (gesagt)',
    ],
  },
  {
    id: 'ifc-ansicht',
    name: 'IFC-Ansicht',
    description:
      'Das Modell ansehen — nur exakt lesbare Geometrie, der Rest mit Grund; Räume und Bauteile wählen, Befunde der BIM-Prüfung und Zeilen der Informationsauswertung hervorheben',
    maturity: 'experimental',
    available: true,
    icon: 'cube',
    phase: 'grundlagen',
    // Optional: a BIM-Prüfung's findings or an ITO list, to highlight what they name.
    inputs: ['findings', 'list'],
    outputs: [],
    files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
    contains: [
      'Grundriss je Geschoss und Axonometrie',
      'Nicht exakt Lesbares wird genannt, nie angenähert',
      'Auswahl über die Selektion des BIM-Moduls',
      'Hervorheben per GlobalId, Unbekanntes wird gezählt',
    ],
  },
  {
    id: 'vergabeterminplan',
    name: 'Vergabeterminplan',
    description:
      'Aus dem Bauzeitenplan die Vergabe- und LV-Termine je Los rückwärts rechnen — der Plan ist ein Ergebnis des Bausteins; ins Projekt (Werkzeug Terminplan) kommt er erst, wenn der Planer ihn übernimmt',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'grundlagen',
    inputs: [],
    outputs: [],
    // A schedule read by „Termine lesen“ comes on a wire, before the file the block holds.
    files: {
      inputs: [{ label: 'Bauzeitenplan', format: 'liste', kind: 'termine' }],
      outputs: [{ label: 'Terminplan', format: 'dokument' }],
    },
    contains: [
      'Lose aus den Gewerken des Projekts',
      '80/20-Regel und Verfahrensarten, Werte vom Planer zu bestätigen',
      'LV-Terminplan je Los, ICS-Export',
      'Spalte „Gewerk“ vor Synonymen wie „Vorgang“ — die Wahl wird gemeldet',
    ],
  },
  // Vorlagen
  {
    id: 'vorlagenbibliothek',
    name: 'Vorlagenbibliothek',
    description:
      'Büro-Standard-LVs, Positionen und Textbausteine als Vorlage — die Bibliothek liegt in den eigenen Einstellungen, nicht im Projekt; Positionen kommen ohne Menge und Preis',
    maturity: 'experimental',
    available: true,
    icon: 'tree',
    phase: 'vorlagen',
    inputs: [],
    outputs: ['positions', 'text'],
    contains: [
      'Fassungen je Quelle, gleiche Datei-ID = nichts Neues',
      'Keine Mengen, keine Preise in einer Vorlage',
      'Produktnamen werden markiert, nie entfernt',
      'Als Datei (lvstudio-bibliothek/1) und XLSX-Übersicht',
    ],
  },
  {
    id: 'lv-morph',
    name: 'LV-Morph',
    description:
      'Ein LV umbauen: Titel zusammenlegen, teilen, umbenennen, OZ-Maske und Nummerierung — erst Vorschau, dann Übernehmen als ein Rückgängig-Schritt',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'vorlagen',
    // A filter on the LV (0058 Nr. 3): the wire carries the previewed LV; the project's LV changes
    // only with „Übernehmen“.
    inputs: ['lv'],
    outputs: ['lv'],
    steps: ['Plan', 'Vorschau', 'Übernehmen'],
    contains: [
      'Nichts wird automatisch aufgelöst',
      'Vorschau als LV-Vergleich alt ↔ neu',
      'Zuordnung alte OZ → neue OZ als CSV/XLSX',
    ],
  },
  // Mengen & Preise
  {
    id: 'mengen-aus-pdf',
    name: 'Mengen aus PDF-Plan',
    description:
      'Flächen, Längen und Stückzahlen aus einem Vektor-PDF — ohne Kalibrierung keine Menge; die Aufmaßtabellen gehen über „Listen → LV“',
    maturity: 'experimental',
    available: true,
    icon: 'sigma',
    phase: 'mengen',
    inputs: [],
    outputs: ['list'],
    files: { inputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }], outputs: [] },
    steps: ['Kalibrieren', 'Messen', 'Beschriftung', 'Symbole', 'Aufmaß'],
    contains: [
      'Maßstab aus dem Plankopf nur als Vorschlag',
      'Fläche nur aus exakten Eckpunkten, Kurven werden genannt',
      'Symbole nach Form gruppiert, benannt vom Planer',
      'Abgleich Stempel ↔ Polygon ↔ Raumbuch als Befund',
    ],
  },
  {
    id: 'kostengruppen-din276',
    name: 'Kostengruppen DIN 276',
    description:
      'Jeder Position eine Kostengruppe — aus der Kostenberechnung, der IFC-Klasse oder Stichwörtern des Planers; Widersprüche werden gemeldet, nie entschieden',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'mengen',
    inputs: ['lv', 'costs'],
    outputs: ['costs'],
    files: { inputs: [{ label: 'IFC', format: 'ifc' }], outputs: [] },
    contains: [
      'Zuordnung des Planers vor Vorschlag',
      'Regeln je Bauteil: Klasse, Bauteiltyp, außen/innen, tragend — fehlende Angabe ist „unklar“, nie „nein“',
      'KG-Namen nur aus der Kostenberechnung',
      'Summen je KG, Lücken gezählt, nie mit 0 gerechnet',
    ],
  },
  // Texte
  {
    id: 'normverweise',
    name: 'Normverweise',
    description:
      'Verweise auf DIN, DIN EN, VDI und VOB im LV prüfen — Bezeichnung und Ausgabe gegen die eigene Normenliste, nie Normtext',
    maturity: 'experimental',
    available: true,
    icon: 'checkc',
    phase: 'texte',
    inputs: ['lv'],
    outputs: ['findings'],
    contains: [
      'Ohne Ausgabe: Hinweis',
      'Älter oder ersetzt laut eigener Normenliste: auffällig',
      'Ohne eigene Normenliste: „nicht geprüft“',
    ],
  },
  {
    id: 'lv-qualitaet',
    name: 'Qualitätsprüfung (LV)',
    description:
      'Struktur, Produkte, Texte, Nebenleistungen und Normverweise in einem Bericht — berichtet, ändert nie; was nicht geprüft wurde, steht dabei',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'texte',
    // The Leitfabrikat list is optional, as for the Produktcheck.
    inputs: ['lv', 'products'],
    outputs: ['findings'],
    contains: [
      'Kurz- gegen Langtext (Maße, Material)',
      'Platzhalter, Zulage ohne Grundposition',
      'Nebenleistungen nur mit eigener Liste',
      '„Nicht geprüft“ ist kein „nichts gefunden“',
    ],
  },
  // Übergeordnet — the three are retired: not offered, not in a
  // new project; a project that has them keeps them, and they run as before.
  {
    id: 'baustelleneinrichtung',
    name: 'Baustelleneinrichtung',
    description:
      'Positionen für Einrichten, Vorhalten, Räumen, Container, Bauzaun — Bauzeit aus dem Terminplan; fehlende Werte bleiben „Menge fehlt“',
    maturity: 'experimental',
    available: true,
    retired: {
      reason:
        'Die Baustelleneinrichtung ist meist eine Nebenleistung und wird jetzt im Leistungsfächer eingetragen: als Nebenleistung, Besondere Leistung oder Standardposition, mit der Menge, die der Planer einträgt.',
    },
    icon: 'list',
    phase: 'uebergeordnet',
    inputs: [],
    outputs: ['positions'],
    contains: [
      'Titel „00 Übergeordnete Positionen“ im LV des Gewerks',
      'Monate anteilig je Kalendermonat',
      'Kein Wortlaut: Langtext [Text vom Büro] plus Werte',
    ],
  },
  {
    id: 'geruest',
    name: 'Gerüst',
    description:
      'Gerüstflächen aus Außenwänden des Modells (nur erklärte Mengen) oder aus einer Liste — Zuschläge sind Planerwerte und starten leer',
    maturity: 'experimental',
    available: true,
    retired: {
      reason:
        'Das Gerüst ist meist eine Nebenleistung und wird jetzt im Leistungsfächer eingetragen: als Nebenleistung, Besondere Leistung oder Standardposition, mit der Menge, die der Planer einträgt.',
    },
    icon: 'sigma',
    phase: 'uebergeordnet',
    inputs: ['list'],
    outputs: ['positions'],
    files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
    contains: [
      'Außenwand nur mit IsExternal, Länge × Höhe aus Qto_WallBaseQuantities',
      'Wände ohne Kennzeichen oder Mengen werden genannt',
      'Vorhaltung über die Grundstandzeit',
    ],
  },
  {
    id: 'stundenlohn',
    name: 'Planungs- und Stundenlohnleistungen',
    description:
      'Stundenlohnarbeiten je Qualifikation, Planungsleistungen, Zulagen, Material nach Nachweis',
    maturity: 'experimental',
    available: true,
    retired: {
      reason:
        'Stundenlohnarbeiten sind normale Positionen: sie kommen wie jede andere Position ins LV, z. B. aus dem Leistungsfächer, aus „Positionen aus Datei“ oder von Hand.',
    },
    icon: 'list',
    phase: 'uebergeordnet',
    inputs: [],
    outputs: ['positions'],
    contains: ['Stunden starten leer = Menge fehlt', 'Zuschlag nur als Langtextzeile'],
  },
  // Export
  {
    // The Tabelle Ausgabe-Baustein. The id stays for saved workflows: it was once
    // „Weitere Formate“ (Excel-LV, Word-LV); now it also writes the station's CSV.
    id: 'weitere-formate',
    name: 'Tabelle schreiben',
    description:
      'Das LV als Tabelle schreiben: Excel-LV (unbepreist mit Marker zum Zurücklesen, bepreist), Mengenermittlung als CSV, Word-LV — nur auf Klick „Schreiben“; GAEB schreibt „GAEB schreiben“',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'export',
    inputs: ['lv'],
    outputs: [],
    files: {
      inputs: [],
      outputs: [
        { label: 'xlsx', format: 'liste' },
        { label: 'csv', format: 'liste' },
        { label: 'docx', format: 'dokument' },
      ],
    },
    contains: [
      'Format in der Einstellung: Excel-LV, Excel-LV bepreist, CSV, Word-LV',
      'Excel und Word wie die Knöpfe der Seite, CSV wie die Export-Station',
      'Schreibt nur auf Klick, nie im Hintergrund',
      'GAEB 90/2000: erkannt, nicht gelesen; ÖNORM wird nicht geschrieben',
    ],
  },
  /* --------------------------- Ein- und Ausgabe-Bausteine */
  // Like TouchDesigner's „Movie File In / Out“: one block per data kind that reads a file into the
  // net or writes one out of it. The readers that existed stay (Raumliste, Excel, IFC → Tabelle …);
  // these fill the kinds that had none. An Ausgabe writes only on „Schreiben“ and with the exporter
  // the rest of the app uses — never a second path, never in the background.
  {
    id: 'pdf-schreiben',
    name: 'PDF schreiben',
    description:
      'Das LV als PDF schreiben: für Bieter ohne Preise oder bepreist mit Summen — derselbe PDF-Exporter wie die Export-Station, nur auf Klick „Schreiben“',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'export',
    inputs: ['lv'],
    outputs: [],
    files: { inputs: [], outputs: [{ label: 'PDF', format: 'pdf' }] },
    contains: [
      'Format in der Einstellung: Bieter-PDF (ohne Preise), LV-PDF bepreist',
      'Deckblatt aus der Projektbeschreibung, wenn es eine gibt',
      'Positionen ohne Preis werden gezählt, nie mit 0 gedruckt',
      'Schreibt nur auf Klick, nie im Hintergrund',
    ],
  },
  {
    id: 'austausch-schreiben',
    name: 'Austausch schreiben',
    description:
      'Das LV für andere Werkzeuge schreiben: lvstudio-lv/1 mit Mengenzeilen, Kostengruppen und Auftragspreisen, wie es Bauablauf-Studio liest — derselbe Exporter wie die Kommandozeile, nur auf Klick „Schreiben“',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'export',
    inputs: ['lv'],
    outputs: [],
    files: { inputs: [], outputs: [{ label: 'lvstudio-lv/1', format: 'liste' }] },
    contains: [
      'Format in der Einstellung: lvstudio-lv/1',
      'Fehlende Menge bleibt „fehlt“',
      'Auftragspreise aus dem Auftrags-LV der Abrechnung, wo es eines gibt',
      'Schreibt nur auf Klick, nie im Hintergrund',
    ],
  },
  {
    id: 'bericht-schreiben',
    name: 'Bericht schreiben',
    description:
      'Die Befunde der Prüfungen als Bericht schreiben, als Tabelle (CSV) oder PDF: Prüfung, Schwere, OZ, Befund, Hinweis, Belege — mit den Tabellen-Schreibern des Wandlers, nur auf Klick „Schreiben“',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    phase: 'export',
    inputs: ['findings'],
    outputs: [],
    files: {
      inputs: [],
      outputs: [
        { label: 'csv', format: 'liste' },
        { label: 'PDF', format: 'pdf' },
      ],
    },
    contains: [
      'Format in der Einstellung: Befunde als CSV, Prüfbericht als PDF; BCF bleibt im Werkzeug BIM-Prüfung',
      'Befunde des Mengenchecks, der Qualitätsprüfung, der Normverweise, des Produktchecks und der BIM-Prüfung',
      'Was keine Zeile werden kann, wird gezählt und genannt',
      'Schreibt nur auf Klick, nie im Hintergrund',
    ],
  },
  {
    id: 'preise-lesen',
    name: 'Preise lesen',
    description:
      'Preise aus einer Datei lesen: ein Angebot (X84) oder eine eigene Preisdatenbank (lvstudio-preisdatenbank/1 und /2) — je Preis OZ, Kurztext, Einheit, EP und Bieter; ein fehlender Preis bleibt leer',
    maturity: 'experimental',
    available: true,
    icon: 'sigma',
    phase: 'vergabe',
    // The LV (or LV part) whose prices are read.
    inputs: ['lv'],
    outputs: ['prices', 'lv'],
    outputLabels: { lv: 'LV mit Preisen' },
    files: { inputs: [{ label: 'X84 / Preisdatenbank', format: 'gaeb' }], outputs: [] },
    contains: [
      'X84 über den Leser des AVA-Rückimports (Ergebnis prüfen)',
      'Preisdatenbank über ihren eigenen Leser; Zeilen, die nicht passen, gezählt',
      'Schreibt nichts in die Preisdatenbank — das macht „In Preisdatenbank übernehmen“ auf Klick',
    ],
  },
  {
    id: 'modell-lesen',
    name: 'Modell lesen',
    description:
      'Ein IFC-Modell lesen und als Modell weitergeben, ohne Räume zuzuordnen — für BIM-Prüfung, Informationsauswertung, IFC → Tabelle, IFC-Ansicht und Gerüst',
    maturity: 'experimental',
    available: true,
    icon: 'cube',
    phase: 'grundlagen',
    inputs: [],
    outputs: [],
    files: {
      inputs: [{ label: 'IFC', format: 'ifc' }],
      outputs: [{ label: 'Modell', format: 'ifc', kind: 'model' }],
    },
    contains: [
      'Liest die IFC-Datei im Baustein, sonst das geladene Modell',
      'Schema und Anzahl der Objekte im Bericht',
      'Räume aus dem Modell: weiter der Baustein „BIM / IFC-Raumdaten“',
    ],
  },
  {
    id: 'termine-lesen',
    name: 'Termine lesen',
    description:
      'Einen Bauzeitenplan lesen — den Plan aus Bauablauf-Studio (bauablauf-plan/1) oder eine Tabelle — und als Termine weitergeben, z. B. an den Vergabeterminplan',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    phase: 'grundlagen',
    inputs: [],
    outputs: [],
    files: {
      inputs: [{ label: 'bauablauf-plan/1, xlsx/csv', format: 'liste' }],
      outputs: [{ label: 'Termine', format: 'liste', kind: 'termine' }],
    },
    contains: [
      'Liest Dateien aus Bauablauf-Studio (learnbymaking.com/bauablauf)',
      'Vorgänge, Lose, Statusdatum und Basisplan im Bericht',
      'Vorgang ohne Gewerk oder mit unlesbarem Datum: genannt, nicht geraten',
      'MSPDI (Microsoft Project XML): geplant, noch kein Leser',
    ],
  },
  // AVA-Datenaustausch (decision 0046). The dispatch and the re-import are store
  // actions; the block reports the sync status and the Prüfliste of its LV.
  {
    id: 'ava-austausch',
    name: 'AVA-Datenaustausch',
    description:
      'Was an welche AVA ging und was zurückkam: Austauschprotokoll, Änderungen seit Versand, Synchronstatus je Position, Prüfliste vor dem Export — berichtet, übernimmt nie von selbst',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    phase: 'export',
    // An LV Ausgabe (0058 Nr. 3): it writes the exchange files and hands nothing on a wire; its
    // report is read from the run like every viewer's.
    inputs: ['lv'],
    outputs: [],
    files: {
      inputs: [{ label: 'X82/X84/X86', format: 'gaeb' }],
      outputs: [{ label: 'X83/X82 + PDF + Excel (ZIP)', format: 'gaeb' }],
    },
    steps: ['Prüfliste', 'Versand', 'Rücklauf', 'Abgleich'],
    contains: [
      'Austauschprotokoll je Versand und Rücklauf, nur ergänzt',
      'Synchronstatus in Worten: nicht versandt, versandt, geändert, Abweichung, übernommen, Konflikt',
      'AVA-Profile ohne Behauptungen, Erfahrungen trägt das Büro ein',
      'Rundreise-Test mit dem eigenen Leser (der Test selbst ohne XSD-Prüfung)',
      'geschriebenes GAEB gegen XSD 3.3 geprüft und in einem AVA-Programm eingelesen, gelesenes mit dem eigenen Leser',
    ],
  },
];
