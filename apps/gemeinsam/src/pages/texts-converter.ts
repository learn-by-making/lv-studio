/** Die Wörter des Wandlers (Quelle → Ziel, Übersicht, einzelne Wandler, Eigenschaften, Zuletzt). */
import type { FileFormat, ReportLine, TargetBlock } from '@lv-studio/drehscheibe';

/** The formats, short, as the buttons and the column heads say them. */
const FORMAT: Record<FileFormat, string> = {
  xlsx: 'Excel',
  csv: 'CSV',
  pdf: 'PDF',
  gaeb: 'GAEB',
  docx: 'Word',
  ifc: 'IFC',
  json: 'LV-Studio',
  txt: 'Text',
};

const n = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count.toLocaleString('de-DE')} ${many}`;

export const TEXTS_CONVERTER = {
  /** The accessible name of the Wandler's work area. */
  title: 'Wandler',
  /* the bar under the head: the three views of the middle */
  views: 'Ansicht des Wandlers',
  view: {
    umwandeln: 'Quelle → Ziel',
    uebersicht: 'Übersicht',
    einzeln: 'Einzelne Wandler',
  } as Record<'umwandeln' | 'uebersicht' | 'einzeln', string>,
  /* the three columns */
  source: 'Quelle',
  sourcePreview: 'Vorschau Quelle',
  /** The line between two columns, to drag (or the arrow keys; a double click resets). */
  divider: (left: string, right: string) => `Teilung zwischen „${left}“ und „${right}“ verschieben`,
  targetPreview: 'Vorschau Ziel',
  /* a preview's zoom, in its column's head */
  zoomOut: 'Verkleinern',
  zoomIn: 'Vergrößern',
  zoomValue: (percent: number) => `${percent} %`,
  zoomReset: 'Zoom zurücksetzen auf 100 % (Strg oder Alt + Mausrad zoomt)',
  zoomOf: (name: string) => `Zoom: ${name}`,
  sources: 'Dateien der Quelle',
  files: (count: number) => n(count, 'Datei', 'Dateien'),
  choose: 'Datei wählen …',
  /** The list of the source while it is empty: the state in a word, the explanation as its tip. */
  noFiles: 'Keine Datei',
  drop: 'Dateien hierher ziehen oder mit „Datei wählen …“ öffnen, auch mehrere auf einmal. Alles bleibt auf diesem Rechner.',
  remove: (name: string) => `${name} aus der Liste nehmen`,
  pickTip: (name: string) => `${name} als Quelle nehmen`,
  fromProject: 'Aus dem Projekt',
  fromProjectNone: 'Jede Datei des Projekts steht schon in der Liste.',
  originLv: 'LV des Projekts, letzter Lauf',
  originBlock: 'von einem Wandler-Baustein geschrieben',
  reading: 'wird gelesen …',
  notRead: 'nicht gelesen',
  noSource: 'Keine Quelle',
  noSourceTip: 'Links eine Datei wählen oder eine Datei hierher ziehen.',
  noTarget: 'Kein Zielformat',
  noTargetTip: 'Unten unter „Zielformat“ eines wählen.',
  writing: 'wird geschrieben …',
  notWritten: 'Nicht geschrieben: der Grund steht im Bericht.',
  /** The message after a writer of „Einzelne Wandler“ could not write: which conversion it was. */
  notWrittenOf: (name: string, target: string) =>
    `${name} → ${target} nicht geschrieben: der Grund steht im Bericht.`,
  noPreview: 'Für diese Datei gibt es keine Vorschau.',
  /** A quantity that is missing, in words: never 0. */
  missing: 'fehlt',
  /** What was read, counted. */
  summaryLv: (titles: number, positions: number) =>
    `${n(titles, 'Gliederungspunkt', 'Gliederungspunkte')}, ${n(positions, 'Position', 'Positionen')}`,
  summaryTables: (tables: number, rows: number, columns: number) =>
    tables > 1
      ? `${tables} Tabellen; die erste ${n(rows, 'Zeile', 'Zeilen')} · ${n(columns, 'Spalte', 'Spalten')}`
      : `${n(rows, 'Zeile', 'Zeilen')} · ${n(columns, 'Spalte', 'Spalten')}`,
  readLv: (titles: number, positions: number) =>
    `${n(positions, 'Position', 'Positionen')} und ${n(titles, 'Gliederungspunkt', 'Gliederungspunkte')} gelesen.`,
  readTables: (tables: number, rows: number, columns: number) =>
    tables > 1
      ? `${tables} Tabellen gelesen; die erste mit ${n(rows, 'Zeile', 'Zeilen')} und ${n(columns, 'Spalte', 'Spalten')}.`
      : `${n(rows, 'Zeile', 'Zeilen')} und ${n(columns, 'Spalte', 'Spalten')} gelesen.`,
  moreRows: (count: number) => `… weitere ${count.toLocaleString('de-DE')} Zeilen nicht gezeigt`,
  moreLines: (count: number) => `… weitere ${count.toLocaleString('de-DE')} Zeilen nicht gezeigt`,
  moreBlocks: (count: number) =>
    `… weitere ${count.toLocaleString('de-DE')} Absätze und Tabellen nicht gezeigt`,
  sheets: 'Blätter',
  wordTable: 'Tabelle im Dokument',
  lvTree: (name: string) => `LV ${name}`,
  /** The PDF of the target where it cannot be drawn here (the standalone tool has no PDF display). */
  pdfNotShown: 'PDF ohne Anzeige',
  pdfNotShownTip: 'Die PDF selbst wird hier nicht gezeigt. Sie trägt, was darunter steht; „Umwandeln“ gibt sie heraus.',
  format: FORMAT,
  /** The format a column head names: a GAEB file with its phase („GAEB X83“). */
  formatOf: (format: FileFormat | null, tag: string) =>
    format === null ? tag : format === 'gaeb' ? `GAEB ${tag}` : FORMAT[format],
  /* the targets */
  targets: 'Zielformat',
  /** After the format's name on a target that is planned: only writing is missing (IFC is read completely). */
  planned: 'schreiben: in Vorbereitung',
  blocked: {
    'keine-quelle': 'Erst eine Quelle wählen.',
    liest: 'Die Quelle wird noch gelesen.',
    'nicht-gelesen': 'Die Quelle ist nicht gelesen.',
    'nicht-moeglich': 'Nicht möglich.',
    'in-vorbereitung': 'Der Wandler schreibt noch kein IFC; lesen kann er IFC.',
  } as Record<TargetBlock, string>,
  /** Why a target cannot be chosen, in one line (the button's tooltip and the line under the buttons). */
  whyNot: (label: string, why: string, reason: string | null) =>
    `${label}: ${why}${reason ? ` ${reason}` : ''}`,
  condition: (label: string, condition: string) => `${label}: ${condition}`,
  /** The chosen target goes only under a condition: said in these words, the condition itself in the tip. */
  conditionWord: 'nur unter einer Bedingung',
  gaebPhase: 'GAEB-Phase',
  gaebPhaseAuto: 'automatisch (X82 mit Preisen, sonst X83)',
  gaebPhases: {
    '81': 'X81 · Leistungsbeschreibung, ohne Preise',
    '83': 'X83 · Angebotsaufforderung, ohne Preise',
    '82': 'X82 · Kostenanschlag, mit Preisen',
  } as Record<string, string>,
  /* the report */
  report: 'Bericht',
  reportEmpty: 'Noch nichts gelesen.',
  reportSign: { gelesen: '✓', verworfen: '–', unklar: '!', info: 'i', fehler: '⊗' } as Record<
    ReportLine['kind'],
    string
  >,
  reportKind: {
    gelesen: 'gelesen',
    verworfen: 'verworfen',
    unklar: 'unklar',
    info: 'Hinweis',
    fehler: 'Fehler',
  } as Record<ReportLine['kind'], string>,
  row: (count: number) => `Zeile ${count}`,
  /* the actions */
  openPreview: 'Vorschau öffnen',
  openPreviewTip: 'Die Vorschau des Ziels groß in einem eigenen Fenster',
  convert: 'Umwandeln',
  convertTip: (name: string) => `${name} schreiben und herunterladen`,
  converting: 'wandelt …',
  checkReport: 'Prüfbericht',
  checkReportTip:
    'Je Position nach OZ, was beim Umwandeln unsicher war — zum Prüfen nach dem Import in die AVA (CSV).',
  downloaded: (name: string) => `${name} heruntergeladen.`,
  previewWindow: 'Vorschau',
  /* the tab of a conversion */
  newConversion: 'Neue Umwandlung',
  tab: (source: string, to: string | null) => (to ? `${source} → ${to}` : source),
  /**
   * A conversion opened from a conversion file without its source file (the standalone Wandler): the state in words,
   * the file it waits for, and the way to add it again.
   */
  awaited: {
    state: 'Quelldatei nicht geladen',
    stateTip: (name: string) =>
      `Die Umwandlungsdatei nennt „${name}“, ohne die Datei selbst. Bis sie wieder hinzugefügt ist, wird nichts umgewandelt.`,
    expected: 'Erwartet',
    choose: 'Quelldatei wählen …',
    chooseTip: (name: string) =>
      `„${name}“ wieder hinzufügen. Eine Datei mit anderem Namen wird auch genommen; das wird gesagt.`,
    /** The message once the file is there. */
    loaded: (name: string) => `${name} ist wieder die Quelle.`,
    /** Another file than the one named was taken. */
    other: (expected: string, taken: string) => `Statt „${expected}“ ist jetzt „${taken}“ die Quelle.`,
  },
  /* „Eigenschaften“ */
  properties: {
    kind: 'Umwandlung',
    none: 'Keine Umwandlung gewählt',
    noneTip: 'Links eine Quelle wählen.',
    tabs: 'Teile der Umwandlung',
    tab: { quelle: 'Quelle', ziel: 'Ziel', kette: 'Kette', bericht: 'Bericht' } as Record<
      'quelle' | 'ziel' | 'kette' | 'bericht',
      string
    >,
    file: 'Datei',
    format: 'Format',
    size: 'Größe',
    content: 'Inhalt',
    origin: 'Herkunft',
    notChosen: 'nicht gewählt',
    sheets: 'Blätter',
    header: 'Kopfzeile',
    headerValue: 'fett, fixiert',
    prices: 'Geldspalten',
    pricesValue: (columns: string[]) => `${columns.join(', ')}: 2 Nachkommastellen`,
    phase: 'Phase',
    step: (at: number) => `Schritt ${at}`,
    planned: 'geplant; geschrieben wird beim Wählen des Ziels',
    noChain: 'Erst Quelle und Ziel wählen.',
    errors: 'Fehler',
    errorNone: 'keiner',
  },
  /* „Zuletzt“ */
  recent: {
    title: 'Zuletzt',
    /** The list's explanation: a tip on it. */
    sessionOnly:
      'Was in dieser Sitzung umgewandelt wurde. Die Liste gilt nur für diese Sitzung; nach dem Schließen ist sie leer.',
    none: 'Noch nichts umgewandelt',
    again: (name: string) => `${name} erneut herunterladen`,
    check: (name: string) => `Prüfbericht ${name} erneut herunterladen`,
    time: (at: Date) => at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
  },
  /* „Ablage“: a linked folder with „Quelldateien“ and „Umgewandelt“ (the standalone Wandler) */
  folder: {
    /** The window's tree and its accessible name. */
    tree: 'Ordner der Ablage',
    /** No folder linked: the state in words. */
    none: 'Kein Ordner verknüpft',
    /** The same words in ☰ and in the window. */
    link: 'Ablage verknüpfen …',
    linkTip:
      'Einen Ordner dieses Rechners als Ablage verknüpfen: der Wandler zeigt ihn, legt jede Datei, die Quelle wird, in „Quelldateien“ und speichert in „Umgewandelt“.',
    linked: (name: string) => `Ablage „${name}“ verknüpft.`,
    unsupported:
      'Dieser Browser kann keinen Ordner verknüpfen; Chrome und Edge können es. Dateien lassen sich weiter mit „Datei wählen …“ öffnen oder in das Fenster ziehen.',
    refused: 'Der Ordner wurde nicht verknüpft: der Browser hat Lesen und Schreiben darin nicht erlaubt.',
    failed: 'nicht lesbar',
    failedTip: 'Der Ordner ließ sich nicht lesen. Neu lesen oder die Ablage noch einmal verknüpfen.',
    reading: 'wird gelesen …',
    refresh: 'Ablage neu lesen',
    unlink: 'lösen',
    unlinkTip: 'Die Verknüpfung lösen: der Wandler zeigt den Ordner nicht mehr; im Ordner ändert sich nichts.',
    unlinked: 'Verknüpfung der Ablage gelöst.',
    /** A folder of the Wandler that is not there: the state in a word. */
    missing: 'fehlt',
    create: 'Ordner anlegen',
    createTip: (names: readonly string[]) => `Legt ${names.map((n) => `„${n}“`).join(' und ')} im verknüpften Ordner an.`,
    created: (names: readonly string[]) => `${names.map((n) => `„${n}“`).join(' und ')} angelegt.`,
    notCreated: 'Die Ordner wurden nicht angelegt: der Browser erlaubt das Schreiben in diesen Ordner nicht.',
    empty: 'leer',
    more: (count: number) => `… weitere ${count.toLocaleString('de-DE')} nicht gezeigt`,
    fold: (name: string, open: boolean) => (open ? `${name} zuklappen` : `${name} aufklappen`),
    pickTip: (path: string) => `${path} als Quelle nehmen`,
    /** A file outside „Quelldateien“: taking it as the source moves it there. */
    pickMoveTip: (path: string) => `${path} als Quelle nehmen und nach „Quelldateien“ verschieben`,
    /** The status line after a file became the source and went into „Quelldateien“ („Raumliste.csv → Quelldateien“). */
    moved: (name: string, path: string, createdFolder: boolean) =>
      `${createdFolder ? 'Ordner „Quelldateien“ angelegt; ' : ''}${name} → ${path === `Quelldateien/${name}` ? 'Quelldateien' : path}`,
    notMoved: (path: string) =>
      `${path} ließ sich nicht nach „Quelldateien“ verschieben. Die Datei bleibt, wo sie war, und ist trotzdem die Quelle.`,
    /** A file chosen from outside the folder is copied into „Quelldateien“ (a browser cannot move it). */
    copied: (names: readonly string[], createdFolder: boolean) =>
      `${createdFolder ? 'Ordner „Quelldateien“ angelegt; ' : ''}${names.length === 1 ? names[0] : `${names.length} Dateien`} → Quelldateien (Kopie)`,
    notCopied: (names: readonly string[]) =>
      `${names.join(', ')} ließ sich nicht nach „Quelldateien“ kopieren. Die Datei ist trotzdem in der Liste der Quelle.`,
    /** A file the Wandler cannot read: its name stays, plain. */
    unknownTip: (name: string) => `${name}: kein Format, das der Wandler liest`,
    /** Where a source came from, in „Eigenschaften“. */
    origin: (path: string) => `Ablage · ${path}`,
    notRead: (path: string) => `${path} ließ sich nicht lesen.`,
    /** Writing a conversion into „Umgewandelt“; the download stays „Umwandeln“. */
    save: 'In „Umgewandelt“ speichern',
    saveTip: (name: string) => `${name} schreiben und im Ordner „Umgewandelt“ der Ablage speichern`,
    saved: (path: string, createdFolder: boolean) =>
      createdFolder ? `Ordner „Umgewandelt“ angelegt; ${path} gespeichert.` : `${path} gespeichert.`,
    notSaved: (name: string) =>
      `${name} wurde nicht in der Ablage gespeichert: der Browser erlaubt das Schreiben in diesen Ordner nicht.`,
  },
  /* „Übersicht“: the grid of every pair */
  /** The grid's explanation: a tip on the grid, not a sentence above it. */
  gridLead:
    'Jede Umwandlung läuft über eine Tabelle; das Raster sagt für jedes Paar, ob es geht und warum nicht.',
  grid: 'Umwandlungen von × nach',
  fromTo: 'von \\ nach',
  goes: 'möglich',
  goesNot: 'nicht möglich',
  yes: '✓',
  withCondition: '✓*',
  no: '–',
  legend: '✓ möglich · ✓* nur unter einer Bedingung · – nicht möglich (der Grund steht am Feld)',
  pair: (from: string, to: string) => `${from} → ${to}`,
  pairChain: (chain: string[], condition?: string) =>
    `${chain.join(' · ')}${condition ? ` · ${condition}` : ''}`,
  /* „Einzelne Wandler“: the catalogue */
  /** The catalogue's explanation: a tip on the list, not a sentence above it. */
  singleLead:
    'Jeder Wandler für sich, wie der Katalog ihn nennt. Ein Wandler, der eine Datei liest, zeigt sie unter „Quelle → Ziel“; einer, der eine Tabelle schreibt, wandelt die gewählte Quelle in sein Format und gibt die Datei heraus.',
  catalogue: 'Einzelne Wandler',
  lvTemplate: 'leere LV-Vorlage',
  lvTemplateTip:
    'Eine leere LV-Tabelle mit Kennzeile zum Ausfüllen (Excel); beim Zurücklesen werden die Spalten ohne Raten zugeordnet.',
  show: 'ansehen',
  apply: 'anwenden',
  showTip: (name: string) => `${name}: die gewählte Quelle unter „Quelle → Ziel“ zeigen`,
  applyTip: (name: string) => `${name}: die gewählte Quelle wandeln und herunterladen`,
  hubTip: 'Zur Ansicht „Quelle → Ziel“',
  fitsNot: (format: string) => `braucht eine ${format}-Datei als Quelle`,
  needsSource: 'braucht eine gelesene Quelle',
};
