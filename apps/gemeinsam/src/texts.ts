import type { PrintLayout, PrintColumns } from '@lv-studio/rueckimport';
import { TEXTS_FILING } from './pages/texts-filing.js';
import { TEXTS_AVA } from './pages/texts-ava.js';
import { TEXTS_BIM } from './pages/texts-bim.js';
import { TEXTS_IFC_VIEW } from './pages/texts-ifc-view.js';
import { TEXTS_MODEL_LIST } from './pages/texts-model-list.js';
import { TEXTS_ADOPT } from './pages/texts-adopt.js';
import { TEXTS_LV_COMPARISON } from './pages/texts-lv-comparison.js';
import { TEXTS_REFERENCE_POSITIONS } from './pages/texts-reference-positions.js';
import { TEXTS_TEXT_EDITOR } from './pages/texts-text-editor.js';
import { TEXTS_BLOCK_TEXT } from './pages/texts-block-text.js';
import { TEXTS_AWARD_SCHEDULE } from './pages/texts-award-schedule.js';
import { TEXTS_CREATE } from './dock/texts-create.js';
import { TEXTS_NODE } from './dock/texts-node.js';
import { TEXTS_COSTS } from './pages/texts-costs.js';
import { TEXTS_LV_TABLE } from './lv/texts-lv-table.js';
import { TEXTS_ASSUMPTIONS } from './pages/texts-assumptions.js';
import { TEXTS_PALETTE } from './pages/texts-palette.js';
import { TEXTS_PHASES } from './pages/texts-phases.js';
import { TEXTS_PLANVIEWER } from './pages/texts-planviewer.js';
import { TEXTS_POSITION_VIEW } from './lv/texts-position-view.js';
import { TEXTS_POST } from './pages/texts-post.js';
import { TEXTS_PROJECT_PAGES } from './pages/texts-project-pages.js';
import { TEXTS_QUANTITY_FAN } from './pages/texts-mengenfaecher.js';
import { TEXTS_ITEMS } from './pages/texts-items.js';
import { TEXTS_TRACK_PAGES } from './pages/texts-track-pages.js';
import { TEXTS_DATES } from './pages/texts-dates.js';
import { TEXTS_OVERVIEW } from './dock/texts-overview.js';
import { TEXTS_CONVERTER } from './pages/texts-converter.js';
import { TEXTS_PROJECT_GRAPH } from './dock/texts-project-graph.js';
import { TEXTS_TRANSIT_MAP } from './dock/texts-transit-map.js';
import { TEXTS_WORKFLOW_TABS } from './dock/texts-workflow-tabs.js';
import { TEXTS_WINDOW } from './dock/texts-window.js';
import { TEXTS_BLOCK_STEPS } from './dock/texts-block-steps.js';
import { TEXTS_BLOCK_FLOW } from './dock/texts-block-flow.js';
import { TEXTS_PROPERTIES } from './dock/texts-properties.js';
import { TEXTS_RESULTS } from './dock/texts-results.js';
import { TEXTS_REFRESH } from './dock/texts-refresh.js';
import { TEXTS_LV_STANDS } from './dock/texts-lv-stands.js';
import { TEXTS_ESTIMATES } from './dock/texts-estimates.js';
import { TEXTS_OWN_SETTINGS } from './own-settings/texts-own-settings.js';
import { TIP_WORDS, type TipWords } from './controls/texts-tips.js';
import { TEXTS_PLAN_TIPS } from './pages/texts-plan-tips.js';

export { TEXTS_FILING, TEXTS_AVA, TEXTS_BIM, TEXTS_CREATE, TEXTS_NODE, TEXTS_LV_TABLE, TEXTS_PHASES, TEXTS_PLANVIEWER, TEXTS_POSITION_VIEW, TEXTS_POST, TEXTS_PROJECT_PAGES, TEXTS_ITEMS, TEXTS_TRACK_PAGES, TEXTS_DATES, TEXTS_OVERVIEW, TEXTS_CONVERTER };

/** What the Preisspiegel can show beside the prices (block config `anzeige`). */
export interface BidComparisonDisplay {
  mittel: boolean;
  minMax: boolean;
  ausreisser: boolean;
  budget: boolean;
  referenz: boolean;
}

/**
 * The words of the shared building blocks. Every layout passes a complete set in its own voice
 * (`const reiter: GemeinsamTexte = …`), so a missing word is a compile error, not a key on the
 * screen. `TEXTS` is the plain German set a new layout can start from.
 */
export interface SharedTexts {
  /** Abrechnung (Auftrag, Aufmaß, Nachträge, Rechnungen, Kostenverfolgung). */
  construction: typeof TEXTS_CONSTRUCTION;
  /** Preisdatenbank (Bestand, Suche, Aufnehmen, Quellen, Zuschläge, Synonyme, Index). */
  priceDatabase: typeof TEXTS_PRICE_DATABASE;
  /** Kennwerte (Kostenberechnung in Mengen und Preisen) and the Preisauffächerung. */
  costs: typeof TEXTS_COSTS;
  /** Neue Quellwerte: what a new version of a source moved. */
  sourceValues: typeof TEXTS_SOURCE_VALUES;
  /** The visible undo history. */
  history: typeof TEXTS_HISTORY;
  /** Gliederung and Nummerierung (OZ) of the LV. */
  structure: typeof TEXTS_STRUCTURE;
  /** The Positionsfenster of one position. */
  positionWindow: typeof TEXTS_POSITION_WINDOW;
  /** Review list, chat and command palette of the AI side. */
  ai: typeof TEXTS_AI;
  /** AVA-Austausch and the edited LV from the AVA. */
  ava: typeof TEXTS_AVA;
  /** The Ablage tool (office folder, backups). */
  filing: typeof TEXTS_FILING;
  /** The Terminplan tool and its Excel files. */
  dates: typeof TEXTS_DATES;
  /** The Wandler: the grid and one converter at a time. */
  converter: typeof TEXTS_CONVERTER;
  /** The BIM-Prüfung tool. */
  bim: typeof TEXTS_BIM;
  /** The page of the IFC-Ansicht: floor plan, axonometry, colours, an element in „Eigenschaften“ (NE8.1). */
  ifcView: typeof TEXTS_IFC_VIEW;
  /** The page of „Modell → Liste“: Zeilen and Spalten (NE8.2). */
  modelList: typeof TEXTS_MODEL_LIST;
  /** The page of „Übernehmen“: the templates' positions marked (NE8.3). */
  adopt: typeof TEXTS_ADOPT;
  /** The page of „LV-Vergleich“: links, rechts, the Befunde (NE8.4). */
  lvComparison: typeof TEXTS_LV_COMPARISON;
  /** The page of „Bezugspositionen finden“ and the wording in the own settings (NE11.3, NE11.4). */
  referencePositions: typeof TEXTS_REFERENCE_POSITIONS;
  /** The text editor with fields (NE12.3). */
  textEditor: typeof TEXTS_TEXT_EDITOR;
  /** The page of a Hauptbaustein of texts (NE12.5). */
  blockText: typeof TEXTS_BLOCK_TEXT;
  /** The page of „Vergabeterminplan“: Stichtag, the dates per Los (NE8.6). */
  awardSchedule: typeof TEXTS_AWARD_SCHEDULE;
  /** The create dialog of the Baukasten (families, from a wire's end). */
  create: typeof TEXTS_CREATE;
  /** The Baukasten-Übersicht: every block by family, rows or tabs. */
  overview: typeof TEXTS_OVERVIEW;
  /** A node of the Baukasten graph: state sign, parameter window, the shared graph. */
  node: typeof TEXTS_NODE;
  /** The project level of the Baukasten: workflows as nodes, Zuflüsse as wires. */
  projectGraph: typeof TEXTS_PROJECT_GRAPH;
  /** The frame of a window of its own: — □ ⧉ ✕. */
  window: typeof TEXTS_WINDOW;
  /** The steps of a block's surface: the tabs, the switch of the arrangement, the dividers (KA6.5a). */
  blockSteps: typeof TEXTS_BLOCK_STEPS;
  /** A block's page by the one rule (NE7): what arrived at each input, what goes out in the next block's form. */
  blockFlow: typeof TEXTS_BLOCK_FLOW;
  /** The Fahrplan as a transit map and as a tree. */
  transitMap: typeof TEXTS_TRANSIT_MAP;
  /** Result files, ⤓ and „alles herunterladen“, file names, tiles and the file preview (C/D). */
  results: typeof TEXTS_RESULTS;
  refresh: typeof TEXTS_REFRESH;
  /** The Stände of an LV: „Stand sichern“, the list, looking at one, comparing two (NE9). */
  lvStands: typeof TEXTS_LV_STANDS;
  /** Schätzpreise bestätigen and their marks in the LV. */
  estimates: typeof TEXTS_ESTIMATES;
  /** The tabs and stations of the LV-Erstellung, „+ Workflow“. */
  workflowTabs: typeof TEXTS_WORKFLOW_TABS;
  /** The window „Eigenschaften“: the selected position or Baustein. */
  properties: typeof TEXTS_PROPERTIES;
  /** The Post tool (mails → proposals). */
  post: typeof TEXTS_POST;
  /** The project pages: Projekt, Quellen, Vorgaben, Prüfen, Export. */
  projectPages: typeof TEXTS_PROJECT_PAGES;
  /** The Mengenfächer's page: Eingang, Filter, Ausgang (B5.24). */
  quantityFan: typeof TEXTS_QUANTITY_FAN;
  /** Offene Punkte: list, table, Zwischenstände, answers, Einarbeiten, the pinned list. */
  items: typeof TEXTS_ITEMS;
  /** Spur pages: Ausführung, Unterlagen, Übergabe an die AVA, Titel 00. */
  trackPages: typeof TEXTS_TRACK_PAGES;
  /** Formblätter: Datenliste, eigene Listen, Projektdatenblatt, Formblätter, Prüfliste. */
  formSheets: typeof TEXTS_FORM_SHEETS;
  /** Proposed pairs of a returned file: confirm or turn down. */
  assignment: typeof TEXTS_ASSIGNMENT;
  /** Levels of the Baukasten: path line, collapse, step in, open. */
  level: typeof TEXTS_LEVEL;
  /** Phasen bearbeiten: anlegen, umbenennen, verschieben, entfernen. */
  phases: typeof TEXTS_PHASES;
  /** The LV table: search line and row filter. */
  lvTable: typeof TEXTS_LV_TABLE;
  /** The switchable position view: Tabelle, Baum, Liste, Inhalt, Gliederung and Vorschau. */
  positionView: typeof TEXTS_POSITION_VIEW;
  /** The plan viewer of the PDF tool: pages, zoom, snapping, calibration, markups. */
  planviewer: typeof TEXTS_PLANVIEWER;
  /** The words of the tip box and of the switch „Tipps“ (`controls/tips.tsx`). */
  tips: TipWords;
  /** The PDF tool's tips, the same alone and in LV-Studio (`PlanTipBox`). */
  planTips: typeof TEXTS_PLAN_TIPS;
  /** Begründete Annahmen und ihr Register. */
  assumptions: typeof TEXTS_ASSUMPTIONS;
  /** Die Palette: eigene Workflows und Phasen außerhalb eines Projekts. */
  palette: typeof TEXTS_PALETTE;
  /** Eigene Einstellungen: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank (KA2.7). */
  ownSettings: typeof TEXTS_OWN_SETTINGS;
  /** „Wiederherstellen“ after a reload: the offer of the backup of unsaved work (NB2). */
  recovery: typeof TEXTS_RECOVERY;
  bidComparison: {
    title: string;
    bidder: string;
    chooseBid: string;
    loaded: (file: string) => string;
    /** NE14.3: the offers the Preisspiegel compared, each with its file and the bidder's name (the planner's). */
    offersTitle: string;
    offersNone: string;
    offersNoneTip: string;
    offerTip: string;
    offerRenamed: (file: string, name: string) => string;
    oz: string;
    shortText: string;
    quantity: string;
    estimatedPrice: string;
    budgetPrice: string;
    referencePrice: string;
    statistics: string;
    mittel: string;
    missing: string;
    noPrices: string;
    withoutPrice: (n: number) => string;
    /** Positions with a price but without quantity in the own LV: in no sum (Preisspiegel). */
    withoutQuantity: (n: number) => string;
    estimatedSum: string;
    budgetSum: string;
    notable: string;
    min: string;
    max: string;
    band: string;
    bandCount: (n: number) => string;
    // Rangfolge
    ratingTitle: string;
    rank: string;
    sum: string;
    distance: string;
    notOrdered: string;
    // A missing price and the test with replacements
    missingPrice: (bidder: string, n: number) => string;
    /** How many of the missing prices wait on a proposed pair. */
    ofWhichAssignment: (n: number) => string;
    discount: string;
    ratingSum: string;
    cashDiscount: string;
    cashDiscountTip: string;
    discountTitle: string;
    discountField: (field: 'prozent' | 'betrag' | 'skontoProzent' | 'skontoTage', bidder: string) => string;
    discountColumn: Record<'prozent' | 'betrag' | 'skontoProzent' | 'skontoTage', string>;
    substituteQuestion: string;
    substituteTip: string;
    substituteRule: string;
    substituteRules: Record<'hoechster' | 'mittel' | 'hand', string>;
    substituteInsert: string;
    discardSubstitute: string;
    substituteTitle: string;
    substitutePriceOf: (oz: string, bidder: string) => string;
    substituteRow: (oz: string, shortText: string, bidder: string, price: string) => string;
    substituteNo: (oz: string, bidder: string) => string;
    substituteNoTip: string;
    substituteChanges: (order: string) => string;
    substituteStays: (order: string) => string;
    // Settings
    displayTitle: string;
    display: Record<keyof BidComparisonDisplay, string>;
    referenceBand: string;
    referenceBandTip: string;
    referenceBandEmpty: string;
    confirmed: string;
    preset: string;
    referenceOn: string;
    referenceTip: string;
    sinceYear: string;
    index: (year: number) => string;
    /** The chain in one line (from `indexStand()` of the package), in the layout's voice. */
    indexState: (state: string) => string;
    // Budget
    loadBudget: string;
    removeBudget: string;
    budgetTip: string;
    budgetLoaded: (file: string) => string;
    // Outliers
    outlierTitle: string;
    noOutlier: string;
    comparedWith: string;
    referenceValue: string;
    deviation: string;
    finding: string;
    referenceName: Record<'feld' | 'schaetzung' | 'budget' | 'referenz', string>;
    // Print
    printTitle: string;
    printKind: Record<'spiegel' | 'ausreisser', string>;
    printLayout: string;
    layout: Record<PrintLayout, string>;
    columns: Record<keyof PrintColumns, string>;
    printBidder: string;
    markersMinMax: string;
    markerOutlier: string;
    printRating: string;
    format: Record<'pdf' | 'xlsx' | 'csv', string>;
    download: string;
    inDatabase: string;
    inDatabaseTip: string;
    adoptNow: string;
  };
}

/** Formblätter, plain German. */
/** Proposed pairs of a returned file, plain German. */
export const TEXTS_ASSIGNMENT = {
  title: (n: number) => `Zuordnung prüfen (${n})`,
  confirmTip: 'Erst nach „bestätigen“ zählt ihr Preis bzw. wird die Position übernommen. Die Antwort wird mit dem Projekt gespeichert und gilt beim nächsten Rücklauf derselben Position wieder.',
  proposed: 'vorgeschlagen',
  withoutText: '(ohne Kurztext)',
  withoutPrice: 'ohne Preis',
  confirm: 'bestätigen',
  reject: 'ablehnen',
  confirmed: (file: string, lv: string) => `Zuordnung bestätigt: Datei ${file} → LV ${lv}`,
  rejected: (file: string, lv: string) => `Zuordnung abgelehnt: Datei ${file} gehört nicht zu ${lv}`,
  columns: { source: 'Quelle', file: 'in der Datei', lv: 'im LV', reason: 'Grund', ep: 'EP', action: '' },
};

/** Levels of the Baukasten: Workflow nodes, stepping in and out. */
export const TEXTS_LEVEL = {
  path: 'Ebene',
  top: 'Workflow',
  /** Asked after „Zu einem Workflow zusammenfassen …“ (14 Dec 2026: the row of the choice went): the name of the Workflow to come. */
  nameQuestion: 'Name des neuen Workflows',
  namePreset: 'Workflow',
  /** „Eigenschaften“ of a Workflow chosen in the Baukasten (`NodeGeneral`). */
  expand: 'aufklappen',
  collapsed: (name: string) => `Workflow „${name}“ angelegt`,
  expanded: (name: string) => `„${name}“ aufgeklappt`,
  /** The field of a Workflow chosen in the Baukasten: how many Bausteine it holds besides IN and OUT. */
  insideName: 'Bausteine innen',
  /** A block's page, from „Eigenschaften“ (`BlockPageWays`). */
  openPage: 'Seite öffnen',
  openPageWindow: 'im eigenen Fenster',
  /**
   * The right-click menu of the Baukasten (`KitMenu`, 14 Dec 2026): plain nouns and verbs. Everything in it also
   * stands at a visible place („Eigenschaften“, the node, the tabs).
   */
  menu: {
    label: (name: string) => `Menü von „${name}“`,
    labelChosen: (n: number) => `Menü der ${n} gewählten Bausteine`,
    chosen: (n: number) => `${n} Bausteine gewählt`,
    openPage: 'Seite öffnen',
    openWindow: 'Im eigenen Fenster öffnen',
    refresh: (sign: string) => `Aktualisieren ${sign}`,
    rename: 'Umbenennen',
    checkpointOn: 'Prüfpunkt setzen',
    checkpointOff: 'Prüfpunkt entfernen',
    remove: 'Löschen',
    open: 'Öffnen',
    expand: 'Aufklappen',
    collapse: 'Zu einem Workflow zusammenfassen …',
    /** Why an entry cannot act now: its tooltip (the graph's lock has its own reason). */
    noPage: 'Dieser Baustein hat keine eigene Seite.',
    noPageWindow: 'Diese Seite öffnet nur in der Mitte.',
    noRefresh: 'IN und OUT laufen nicht selbst.',
    planned: 'Noch nicht gebaut: läuft nicht.',
    running: 'Ein Lauf läuft gerade.',
    noCheckpoint: 'Einen Prüfpunkt hat nur ein Baustein, nicht IN, OUT oder ein Workflow.',
  },
  /** What the Baukasten asks after its menu, the Entf key or „Eigenschaften“ of several Bausteine (`KitAsk`). */
  ask: {
    renameLabel: (name: string) => `„${name}“ umbenennen`,
    name: 'Name',
    rename: 'Umbenennen',
    collapseLabel: (n: number) => `${n} Bausteine zu einem Workflow zusammenfassen`,
    collapse: 'Zusammenfassen',
    cancel: 'Abbrechen',
    removeLabel: 'Löschen',
    remove: (names: readonly string[], wires: number) =>
      `${names.length === 1 ? `„${names[0]}“` : `${names.length} Bausteine`} löschen?${wires > 0 ? ` ${wires === 1 ? 'Ein Kabel geht' : `${wires} Kabel gehen`} mit.` : ''}`,
    removeYes: 'Löschen',
    removeNo: 'Behalten',
    close: 'Schließen',
    removed: (n: number) => (n === 1 ? 'Ein Baustein gelöscht.' : `${n} Bausteine gelöscht.`),
  },
  /** „Eigenschaften“ of two or more Bausteine chosen in the Baukasten (Umschalt-Klick; `ChosenBlocksProperties`). */
  chosen: {
    kind: 'Auswahl',
    name: (n: number) => `${n} Bausteine`,
    blocks: 'Bausteine',
    gone: 'Die gewählten Bausteine stehen nicht mehr auf dieser Ebene.',
  },
};

export const TEXTS_FORM_SHEETS = {
  local: 'nur in diesem Browser',
  localTip: 'Für Sicherung und Team: als Datei sichern und in einen gemeinsamen Ordner legen. Die Werte gehören zum Projekt.',
  example: 'Beispiel – erfundene Formblätter, kein amtliches Formular, wird nicht gespeichert.',
  showExample: 'Beispiel ansehen',
  exampleBack: 'zurück zu den eigenen Formblättern',
  backUpFile: 'als Datei sichern',
  readFile: 'Datei einlesen',
  numbers: (f: number, e: number) => `${f} Formblätter · ${e} eigene Felder`,
  noProject: 'kein Gewerk geöffnet',
  noProjectTip: 'Datenliste und Prüfliste gehören zu einer Vergabe. Die Formblätter selbst lassen sich hier verwalten.',
  // Datenliste
  dataTitle: 'Datenliste dieser Vergabe',
  fehlt: '— fehlt',
  readOnly: 'aus dem LV, nicht änderbar',
  fromList: 'aus der Liste, nicht änderbar',
  placeholderOf: (label: string) => `{${label}}`,
  ownTitle: 'Eigenes Feld anlegen',
  ownLabel: 'Bezeichnung',
  ownKind: 'Art',
  create: 'anlegen',
  remove: 'entfernen',
  really: 'wirklich entfernen?',
  kind: { text: 'Text', mehrzeilig: 'mehrzeilig', datum: 'Datum', betrag: 'Betrag', zahl: 'Zahl', 'ja-nein': 'ja / nein' },
  // Eigene Listen
  listTitle: 'Eigene Listen',
  readList: 'eigene Liste einlesen',
  readListTip: 'Excel oder CSV: Projektdaten, Terminlisten je Gewerk, Prüflisten einer Vergabe … Die Spalten werden Platzhalter wie {Submission} – für Formeln und Formblätter.',
  noLists: 'keine eigene Liste',
  listDetails: (n: number) => `Angaben (${n})`,
  listTable: (n: number) => `Tabelle mit ${n} Zeile${n === 1 ? '' : 'n'}`,
  listKey: 'Zeile über Spalte',
  listNo: '— keine —',
  listRow: 'Zeile',
  listAutomatic: 'automatisch',
  listRowWord: (n: number, text: string) => `Zeile ${n}: ${text}`,
  // Projektdatenblatt
  datasheetTitle: 'Projektdatenblatt',
  datasheetGroup: (g: string) => `${g}: ins Projektdatenblatt`,
  // Formblätter und Editor
  formTitle: 'Formblätter',
  noFormSheets: 'noch keine Formblätter',
  readPdf: 'PDF-Formular einlesen',
  readPdfTip: 'Aus einem ausfüllbaren PDF werden die Felder gelesen und nach dem Namen zugeordnet – als Vorschlag.',
  fresh: 'Neues Formblatt',
  newName: 'Name des neuen Formblatts',
  oeffnen: 'bearbeiten',
  isExample: 'Beispiel (fiktiv)',
  name: 'Name',
  identifier: 'Kennung',
  fromPdf: (d: string, n: number) => `aus ${d}, ${n} Seite${n === 1 ? '' : 'n'}`,
  columns: { field: 'Feld', source: 'Quelle', valueFrom: 'Wert aus', required: 'Pflicht', assignment: 'Zuordnung', action: '' },
  source: { daten: 'Datenliste', formel: 'Formel', fest: 'fester Text', ankreuzen: 'ankreuzen, wenn', hand: 'von Hand', offen: 'nicht zugeordnet' },
  formel: 'Formel',
  formulaTip: 'Beispiele: {Bauvorhaben}, {Bauort} · = {lvNetto} * 1,19 · = {Angebotsfrist} + 30. Fehlt ein Wert, bleibt das Feld leer.',
  formulaFormat: 'Ergebnis als',
  formulaFormats: { '': 'automatisch', text: 'Text', datum: 'Datum', betrag: 'Betrag', zahl: 'Zahl' },
  placeholder: 'Platzhalter einfügen',
  insert: (p: string) => `${p} in die Formel einfügen`,
  same: 'gleich (leer: „ja")',
  fixedText: 'Text',
  proposed: 'vorgeschlagen',
  confirmed: 'bestätigt',
  confirm: 'bestätigen',
  confirmAll: 'alle Zuordnungen bestätigen',
  fieldNew: 'Feld hinzufügen',
  fieldName: 'Name des neuen Felds',
  removeField: 'Feld entfernen',
  removeForm: 'Formblatt entfernen',
  // Vorschau
  previewTitle: 'So wird es ausgefüllt',
  previewColumns: { field: 'Feld', entry: 'Eintrag', state: 'Stand', provenance: 'Herkunft' },
  state: { gefuellt: 'gefüllt', fehlt: 'fehlt', hand: 'von Hand', offen: 'nicht zugeordnet', unbekannt: 'Feld unbekannt' },
  required: 'Pflicht',
  fillAid: 'Ausfüllhilfe',
  pdfFill: 'PDF-Formular ausfüllen',
  pdfFillTip: 'Nur bestätigte Zuordnungen werden ins PDF geschrieben.',
  format: { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' },
  // Prüfliste
  checkTitle: 'Prüfliste dieser Vergabe',
  belongsAdd: 'gehört zu dieser Vergabe',
  noInBundle: 'kein Formblatt ausgewählt',
  checkColumns: { formSheet: 'Formblatt', state: 'Stand', hint: 'Hinweis', action: '' },
  abhaken: 'abhaken',
  removeTick: 'Haken entfernen',
  checklist: 'Prüfliste',
};

/** „Neue Quellwerte", plain German. */
export const TEXTS_SOURCE_VALUES = {
  title: (n: number) => `${n} neue${n === 1 ? 'r' : ''} Quellwert${n === 1 ? '' : 'e'}`,
  from: (file: string) => `seit ${file}`,
  fieldChoice: 'Feld',
  fields: { all: 'alle Felder', quantity: 'Menge', unit: 'Einheit', shortText: 'Kurztext', longText: 'Langtext', position: 'Position' },
  count: (n: number) => `${n} Änderung${n === 1 ? '' : 'en'}`,
  all: 'alle bestätigen',
  confirmTip: 'Bestätigen heißt: gesehen. Die Werte stehen schon im LV; Werte von Hand bleiben und werden zu Konflikten in ihrer Zeile.',
  confirmTitle: 'Gliederungspunkt bestätigen',
  confirm: 'bestätigen',
  newPosition: 'neu',
  omitted: 'entfallen',
  columns: { oz: 'OZ', shortText: 'Kurztext', field: 'Feld', before: 'vorher', fresh: 'neu aus Quelle', difference: 'Differenz', action: '' },
  emptyField: 'keine Änderung',
  no: 'alle Quellwerte bestätigt',
  end: 'Vergleich beenden',
};

/** The AI side: review list, chat, command palette — plain German. */
export const TEXTS_AI = {
  marker: 'KI-Vorschlag',
  human: 'von Hand',
  stale: 'veraltet',
  soFar: 'bisher',
  status: { offen: 'offen', angenommen: 'angenommen', abgelehnt: 'abgelehnt' } as Record<string, string>,
  accept: 'annehmen',
  reject: 'ablehnen',
  reason: 'Grund (optional)',
  toRow: 'zur Zeile',
  proposals: 'Vorschläge',
  openN: (n: number) => `${n} offen`,
  decidedN: (n: number) => `${n} entschieden`,
  onlyOpen: 'nur offene',
  no: 'Keine offenen Vorschläge.',
  chooseFile: 'Vorschlagsdatei wählen',
  chooseFileTip: 'Die Vorschlagsdatei des MCP-Helfers (Claude). Sie wird beim Einlesen geprüft wie jede fremde Eingabe; nichts davon ist im Projekt, bevor es einzeln angenommen wird, und Annehmen und Ablehnen stehen im Protokoll.',
  readNew: (name: string) => `${name} neu lesen`,
  dismissed: 'abgewiesen',
  live: 'Live-Verbindung zum MCP-Helfer · nicht getestet',
  connectionFile: 'Verbindungsdatei des Helfers wählen',
  connectionFileTip: 'Adresse und Token aus der Datei <projekt>.mcp-verbindung.json des Helfers.',
  connectionUnreadable: 'Die Verbindungsdatei enthält keine Adresse mit Token.',
  address: 'Adresse',
  token: 'Token',
  connect: 'verbinden',
  connectTip: 'Nur 127.0.0.1 oder localhost; der Token bleibt in dieser Seite.',
  separate: 'trennen',
  liveState: { verbindet: 'verbindet …', verbunden: 'verbunden', unterbrochen: 'unterbrochen, versucht es erneut' },
  liveError: (reason: string) => `nicht erreicht: ${reason}`,
  onlyLocal: 'Nur eine Adresse auf diesem Rechner (127.0.0.1 oder localhost).',
  withSchema: 'Adresse vollständig angeben, mit http:// davor.',
  // the chat
  chatExample: 'z. B. „zeige die Konflikte“',
  ollamaOn: (url: string, model: string) => `KI lokal über ${url} (${model})`,
  mockOn: 'Regel-Probe ohne Modell',
  mockTip: 'Eval-Grundlinie; KI lokal erst mit eingetragener Adresse',
  addressNotUsed: (url: string) => `Adresse „${url}" nicht genutzt; es antwortet die Regel-Probe ohne Modell`,
  foreign: 'Diese Adresse ist weder dieser Rechner noch das eigene Netz.',
  adjust: 'KI lokal einstellen',
  adjustTip: 'Adresse eines Ollama-Dienstes auf diesem Rechner oder im eigenen Netz, mit http:// davor. Leer: es antwortet die Regel-Probe.',
  modelName: 'Modell',
  save: 'übernehmen',
  saved: 'KI lokal eingestellt.',
  who: { planner: 'Eingabe', model: 'Antwort' },
  step: { modell: 'Modell', befehl: 'Befehl', abgewiesen: 'abgewiesen', ungueltig: 'ungültig', fehler: 'Fehler', schluss: 'Ende' } as Record<string, string>,
  thinks: 'arbeitet …',
  input: 'Frage oder Auftrag',
  send: 'senden',
  aborted: 'abgebrochen: zu viele Schritte',
  newProposals: (n: number) => `${n} neue${n === 1 ? 'r' : ''} Vorschlag${n === 1 ? '' : 'e'} in der Liste „Vorschläge"`,
  guardrailsTip: 'Die KI arbeitet nur über die Befehle von LV-Studio: sie liest und schlägt vor, sie ändert keine Menge, exportiert nichts und löscht nichts.',
  // the command palette (Strg+K)
  palette: 'Befehle',
  paletteSearch: 'Befehl suchen …',
  execute: 'ausführen',
  back: 'zurück',
  noCommand: 'Kein Befehl gefunden.',
  /** A command chosen that cannot run now: its name and the reason, in the status line (NE17). */
  cannotNow: (name: string, why: string) => `„${name}“ geht gerade nicht: ${why}.`,
};

/** The Positionsfenster (Stapel's Fokus, later the Lebenslauf), plain German. */
export const TEXTS_POSITION_WINDOW = {
  pricing: 'Preisermittlung',
  pricingTip: 'Nur für dich: woher der Einheitspreis kommt. Wird mit dem Projekt gespeichert und nie exportiert — weder GAEB noch PDF, Tabelle oder AVA.',
  pricingEmpty: 'noch nichts festgehalten',
  priceKind: { schaetzpreis: 'Schätzpreis übernommen', hand: 'EP von Hand', notiz: 'Notiz', datei: 'EP aus Datei' } as Record<'schaetzpreis' | 'hand' | 'notiz' | 'datei', string>,
  priceRange: (min: string, median: string, max: string) => `Spanne: min ${min} · Median ${median} · max ${max}`,
  priceCandidate: { shortText: 'Kandidat', ep: 'EP', source: 'Quelle', date: 'Preisstand', hit: 'Treffer' },
  priceHitOz: 'gleiche OZ',
  priceHitText: (percent: number) => `Text ${percent} %`,
  priceNote: 'Notiz zur Preisermittlung',
  holdPriceNote: 'Notiz festhalten',
  title: 'Positionsfenster',
  withoutShortText: 'Neue Position',
  escCloses: 'Esc schließt',
  close: 'schließen',
  longText: 'Langtext',
  edit: 'bearbeiten',
  quantity: 'Menge',
  withoutCalculationPath: 'von Hand, ohne Rechnung',
  lock: 'Sperren',
  columns: { field: 'Feld', state: 'Stand', action: '' },
  // Keyed by the field names of the model (`OverridableField`, English since gbn/18); the German keys
  // stay for history entries written in an earlier format.
  fields: { shortText: 'Kurztext', longText: 'Langtext', quantity: 'Menge', unit: 'Einheit', kurztext: 'Kurztext', langtext: 'Langtext', menge: 'Menge', einheit: 'Einheit' } as Record<string, string>,
  state: { manualPosition: 'von Hand', fromManual: 'von Hand gesetzt', unlocked: 'entsperrt', locked: 'gesperrt: aus der Quelle berechnet' },
  reset: 'auf Quellwert zurücksetzen',
  unlock: 'entsperren',
  sources: 'Quellen',
  /** What a breakdown row is about, one and many (no arrays: Reiter lowers every text object). */
  subject: {
    raum: { on: 'Raum', more: 'Räumen' },
    tuer: { on: 'Tür', more: 'Türen' },
    einbau: { on: 'Einbau', more: 'Einbauten' },
    bauteil: { on: 'Bauteil', more: 'Bauteilen' },
  } as Record<string, { on: string; more: string }>,
  fromSources: (n: number, singular: string, plural: string) => `aus ${n} ${n === 1 ? singular : plural}`,
  skipped: (n: number) => `${n} übersprungen`,
  history: 'Verlauf',
  noHistory: 'kein Eintrag',
};

/** The visible undo history, plain German. */
export const TEXTS_HISTORY = {
  title: 'Rückgängig',
  empty: 'keine Änderung',
  undoable: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} zurücknehmbar`,
  repeatable: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} wiederholbar`,
  columns: { time: 'Zeit', step: 'Schritt', action: '' },
  untilHereBack: 'bis hier zurück',
  untilHereBefore: 'bis hier wiederholen',
  backReported: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} zurückgenommen`,
  beforeReported: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} wiederholt`,
};

/**
 * The settings „Gliederung“ of the table (GL.3): per level the digits and the step, the positions'
 * digits and step, renumbering, the sums. The Gliederungspunkte are edited in the LV view (GL.4).
 * Plain German; no level names, only „Ebene 1“ … „Ebene 4“.
 */
export const TEXTS_STRUCTURE = {
  title: 'Gliederung und Nummerierung',
  levelsTitle: 'Ebenen',
  noLevels: 'keine Gliederungspunkte',
  noLevelsTip: 'Ebenen entstehen in der Tabelle, mit „Gliederungspunkt darunter“; das LV hat so viele, wie seine Gliederungspunkte haben (höchstens 4).',
  level: (n: number) => `Ebene ${n}`,
  levelCount: (n: number) => `${n} Gliederungspunkt${n === 1 ? '' : 'e'}`,
  positions: 'Positionen',
  positionCount: (n: number) => `${n} Position${n === 1 ? '' : 'en'}`,
  digits: 'Stellen',
  digitsOf: (what: string) => `${what}: Stellen`,
  step: 'Schritt',
  stepOf: (what: string) => `${what}: Schritt`,
  stepOptions: { '1': '1er', '10': '10er' },
  oz: 'OZ',
  example: (oz: string, places: number, max: number) => `${oz} · ${places} von ${max} Stellen`,
  numberingTitle: 'Nummerierung',
  autoMove: 'Beim Verschieben neu nummerieren',
  autoMoveOptions: { aus: 'aus', an: 'an' },
  autoMoveTip: 'Aus: eine verschobene Position nimmt die nächste freie Nummer, die anderen bleiben. An: der Gliederungspunkt wird danach neu nummeriert.',
  renumber: 'Neu durchnummerieren',
  renumberTip: 'Nummeriert das ganze LV in den Schritten oben neu, Gliederungspunkte eingeschlossen.',
  sumsTitle: 'Summen',
  sumsContingency: 'Bedarfspositionen mit GP',
  sumsAddOn: 'Zulagen',
  sumsOptions: { nein: 'nicht in der Summe', ja: 'in der Summe' },
  refused: (why: string) => `Nicht geändert: ${why}`,
} as const;

/** The Preisdatenbank words, plain German; Reiter passes them through `inLowerCase`. */
export const TEXTS_PRICE_DATABASE = {
  numbers: (q: number, p: number, pr: number, b: number) =>
    `${q} Quelle${q === 1 ? '' : 'n'} · ${p} Preis${p === 1 ? '' : 'e'} · ${pr} Projekt${pr === 1 ? '' : 'e'} · ${b} beauftragt`,
  empty: 'noch keine Preise',
  emptyTip: 'Preise kommen von selbst aus jedem Preisspiegel eines Projekts, oder hier aus alten Angeboten und Preisspiegeln.',
  local: 'nur in diesem Browser',
  localTip: 'Für Sicherung und Team: als Datei sichern und in einen gemeinsamen Ordner legen.',
  example: 'Beispiel – erfundene Preise, wird nicht gespeichert.',
  showExample: 'Beispiel ansehen',
  exampleBack: 'zurück zur eigenen Preisdatenbank',
  backUpFile: 'als Datei sichern',
  readFile: 'Datei einlesen',
  clear: 'leeren',
  clearTip: 'löscht alle Preise; vorher als Datei sichern',
  clearYes: 'ja, leeren',
  // Suche
  searchTitle: 'Preise suchen',
  searchTip: 'Jedes Wort muss vorkommen; T30 findet nur T30, nie T90. Preise werden nur innerhalb einer Einheit verglichen.',
  searchText: 'Suchbegriffe, z. B. Innentür T30',
  unit: 'Einheit',
  trade: 'Gewerk',
  allTrades: 'alle Gewerke',
  fromYear: 'ab Jahr',
  hit: (n: number) => `${n} Treffer`,
  statistics: (n: number, min: string, med: string, renderWith: string, max: string) => `${n} Preise · Min ${min} · Median ${med} · Mittel ${renderWith} · Max ${max}`,
  commissionedMedian: (n: number, med: string) => `beauftragt: ${n} · Median ${med}`,
  indexed: 'indexiert',
  columns: {
    shortText: 'Kurztext',
    ep: 'EP',
    indexed: 'EP indexiert',
    bidder: 'Bieter',
    state: 'Stand',
    project: 'Projekt',
    trade: 'Gewerk',
    priceLevel: 'Preisstand',
    notable: 'Auffällig',
  },
  commissioned: 'beauftragt',
  bid: 'Angebot',
  notable: 'auffällig',
  unknown: 'unbekannt',
  exportXlsx: 'Ergebnis als Excel',
  exportCsv: 'Ergebnis als CSV',
  // Aufnehmen
  ingestTitle: 'Preise aufnehmen',
  chooseFile: 'Datei wählen',
  chooseFileTip: 'Ein Angebot (X84) oder Auftrag (X86) eines vergangenen Projekts, oder ein Preisspiegel als Excel/CSV aus der eigenen AVA.',
  chooseLv: 'LV daneben wählen',
  chooseLvTip: 'Ein LV daneben (GAEB oder Kurztextliste) ergänzt die Texte über die OZ.',
  lvChosen: (n: string) => `LV: ${n}`,
  project: 'Projekt',
  bidder: 'Bieter (bei X84/X86 nötig)',
  priceLevel: 'Preisstand (JJJJ-MM-TT)',
  ingest: 'aufnehmen',
  noFile: 'Erst eine Datei wählen.',
  // Quellen und Zuschläge
  sourceTitle: 'Quellen',
  sourceColumns: { file: 'Datei', kind: 'Art', project: 'Projekt', trade: 'Gewerk', priceLevel: 'Preisstand', bidder: 'Bieter', prices: 'Preise', action: '' },
  remove: 'entfernen',
  really: 'wirklich entfernen?',
  surchargeTitle: 'Zuschlag je Vergabe',
  surchargeTip: 'Wer den Auftrag bekam. Ein X86 setzt ihn von selbst.',
  noSurcharge: 'kein Zuschlag',
  surchargeProvenance: (x86: boolean, date: string) => `${x86 ? 'aus X86' : 'vom Planer'}, ${date}`,
  // Einstellungen
  synonymsTitle: 'Eigene Synonyme',
  synonymsTip: 'Eine Gruppe je Zeile, Wörter mit Komma. Welche Wörter gleich sind, legt der eigene Wortschatz fest – T30 und EI30 sind nicht dieselbe Aussage.',
  indexTitle: 'Preisindex',
  indexTip:
    'Indexreihen mit Quelle: von Hand („Jahr=Wert“ oder „2024-Q2=131,5“ je Zeile) oder alle Reihen einer Destatis-Datei. Welche Reihe einen Preis indexiert, entscheidet eine Kette, die erste gesetzte gewinnt: Projekteinstellung · Gewerk, eigene Einstellung · Gewerk, Projekteinstellung · Bauwerksart, eigener Standard-Index. In den Default-Einstellungen leer: eine Indexreihe ist eine veröffentlichte Tabelle, die jemand mit Quelle übernimmt. Ohne Index stehen die Preise wie angeboten.',
  tag: {
    ownStandard: 'eigene · Standard',
    ownTrade: 'eigene · Gewerk',
    projectBuildingType: 'projekt · Bauwerksart',
    projectTrade: 'projekt · Gewerk',
  },
  rowsColumns: { name: 'Reihe', values: 'Werte', source: 'Quelle', role: 'gilt als', action: '' },
  noRow: '— keine —',
  ownTitle: 'Eigene Einstellungen',
  standardChoice: 'Standard-Index (übergeordnet, für alle Gewerke)',
  tradeTip:
    'Eine Reihe je Gewerk, wo das Gewerk anders läuft als der Gesamtindex; ohne gilt der Standard-Index. Mit einer Gewerkereihe steht bei jedem Preis ihr Abstand zum Gesamtindex.',
  tradeRow: (g: string) => `Gewerk ${g}`,
  projectTitle: 'Projekteinstellungen',
  projectTip: 'Gelten nur in diesem Projekt und gehen den eigenen Einstellungen vor.',
  buildingType: 'Bauwerksart (Gesamtindex des Projekts)',
  projectTradeRow: (g: string) => `Gewerk ${g} in diesem Projekt`,
  noProject: 'kein Projekt geöffnet',
  manualTitle: 'Reihe von Hand',
  indexValues: 'Indexwerte (Jahr=Wert je Zeile)',
  // Baustein „In Preisdatenbank übernehmen“
  adoptionTitle: 'In Preisdatenbank übernehmen',
  adoptTip: 'Legt jeden Preis dieses Preisspiegels mit Bieter, Angebotsdatum und Vergabe in der eigenen Preisdatenbank ab, wie angeboten und nicht indexiert; indexiert wird beim Lesen.',
  lot: 'Los',
  award: (project: string, lot: string | null, trade: string | null) =>
    `Vergabe: ${project}${lot ? ` · Los ${lot}` : ' · Los nicht angegeben'}${trade ? ` · ${trade}` : ''}`,
  bidDate: (bidder: string) => `Angebotsdatum ${bidder}`,
  ready: (n: number) => `${n} Preis(e) bereit zur Übernahme.`,
  withoutDate: (bidder: string) => `⚠ Angebotsdatum fehlt: ${bidder}`,
  notIndexableTip: 'nicht indexierbar, bis nachgetragen',
  adopt: 'Übernehmen',
  notRun: 'noch kein Ergebnis',
  notRunTip: 'den Ausgang „Preise“ eines Preisspiegels an diesen Baustein anschließen und neu rechnen',
  // NE8.5: the prices of an LV, on the block's own page.
  adoptionStepLead: 'Die Preise eines LV oder eines Preisspiegels mit ihrer Herkunft in die eigene Preisdatenbank, nur mit „Übernehmen“.',
  adoptTipLv: 'Legt jeden Preis des LV mit seiner Herkunft, dem Preisstand und der Vergabe in der eigenen Preisdatenbank ab, nicht indexiert; indexiert wird beim Lesen.',
  priceLevelOf: 'Preisstand der Preise',
  withoutLevel: (lv: string) => `⚠ Preisstand fehlt: ${lv}`,
  notRunAnyTip: 'ein LV oder den Ausgang „Preise“ eines Preisspiegels anschließen und neu rechnen',
  intakeHead: 'Was in die Preisdatenbank geht',
  intakeSource: (source: string, n: number) => `${source} · ${n} ${n === 1 ? 'Preis' : 'Preise'}`,
  intakeColumns: { oz: 'OZ', short: 'Kurztext', unit: 'Einheit', ep: 'EP', origin: 'Herkunft' },
  leftOut: (n: number) => `${n} ohne Preis oder Einheit ausgelassen`,
  priceLevelMissing: '⚠ Preisstand fehlt',
  priceLevelMissingTip: 'nicht indexiert; Jahr und Quartal angeben',
  priceLevelYear: 'Jahr der Preise',
  priceLevelQuarter: 'Quartal der Preise',
  priceLevelQuarterUnknown: 'Quartal unbekannt',
  setPriceLevel: 'Preisstand setzen',
  readDestatis: 'Baupreisindex von Destatis einlesen (Flatfile CSV) …',
  destatisTip:
    'Die Tabelle 61261 aus GENESIS-Online selbst herunterladen (Format „Flatfile CSV“) und hier einlesen. Alle Reihen der Datei kommen in die eigenen Einstellungen (Gesamt je Bauwerksart und je Bauleistung), mit Quelle nach der Datenlizenz Deutschland; Quartalswerte, wo vorhanden. Welche gilt, wird oben gewählt.',
  destatisRead: (n: number, m: string[]) => `${n} Indexreihe(n) gelesen.${m.length ? ` ${m.join(' · ')}` : ''}`,
  destatisFilter: 'Reihe suchen',
  destatisFilterExample: 'z. B. Büro Trockenbau einschließlich',
  destatisNo: 'keine passende Reihe',
  destatisRow: 'Indexreihe',
  adoptDestatis: 'alle Reihen übernehmen, diese als Standard-Index',
  destatisAll: (n: number) => `alle ${n} Reihen übernehmen`,
  indexName: 'Reihenname',
  indexSource: 'Quelle, Basisjahr',
  save: 'übernehmen',
  // Schätzpreise: die Preisdatenbank als Preisbasis
  asBase: 'Preisdatenbank als Preisbasis',
  baseCount: (n: number) => `${n} Preise in der Preisdatenbank dieses Browsers`,
  baseTip: 'Sie zählen als Kandidaten mit, ohne OZ: eine OZ aus einem anderen Projekt sagt über dieses nichts.',
};

/** The Abrechnung words, plain German; a layout may pass them through `inLowerCase`. */
export const TEXTS_CONSTRUCTION = {
  title: 'Abrechnung',
  // Auftrag
  agreementTitle: 'Auftrags-LV',
  noAgreement: 'noch kein Auftrags-LV',
  noAgreementTip: 'Aus der Vergabe übernehmen, aus einem Preisspiegel dieses Workflows oder eine X86 laden.',
  fromBidComparison: 'aus dem Preisspiegel übernehmen',
  bidderChoice: 'Auftragnehmer im Preisspiegel',
  loadX86: 'Auftrag (X86) laden',
  contractor: 'Auftragnehmer',
  removeAgreement: 'Auftrags-LV entfernen',
  agreementRow: (on: string, n: number, sum: string, without: number) => `${on} · ${n} Positionen · Auftragssumme ${sum}${without ? ` (${without} ohne Preis oder Menge)` : ''}`,
  // Vergabe: the Auftrag
  contractTitle: 'Auftrag',
  noContract: 'noch kein Auftrag',
  noContractTip: 'Den Bieter wählen, der den Auftrag erhält; der Auftrag geht dann an die Abrechnung des Gewerks.',
  contractWithoutMirror: 'kein Preisspiegel',
  contractWithoutMirrorTip: 'Angebote (X84) in den Baustein Preisspiegel laden und ihn laufen lassen.',
  contractBidder: 'Bieter, der den Auftrag erhält',
  contractSet: 'als Auftrag festlegen',
  contractBack: 'Auftrag zurücknehmen',
  // Auftragsdatum and a withdrawn Auftrag
  contractDate: 'Auftragsdatum',
  setContractDate: 'Datum übernehmen',
  contractFrom: (date: string) => `Auftrag vom ${date}`,
  withoutContractDate: 'ohne Auftragsdatum',
  undone: (award: string) => `Auftrag in der Vergabe „${award}“ zurückgenommen`,
  undoneTip: (on: string) => `Die Abrechnung rechnet weiter mit dem Auftrags-LV an ${on}, bis es entfernt oder ein neuer Auftrag übernommen wird.`,
  undoneShort: 'Auftrag in der Vergabe zurückgenommen',
  toAcknowledgement: 'zur Kenntnis nehmen',
  contractNext: 'an die Abrechnung weitergegeben',
  contractNextTip: 'dort wird er übernommen, nie still ersetzt',
  // Incoming from other workflows
  inflowTitle: 'Neu aus anderen Workflows',
  inflowRow: (what: string, from: string, version: number, occasion: string) => `${what} aus „${from}“, Fassung ${version}: ${occasion}`,
  // The way to the Bau workflow
  toConstruction: 'Workflow Abrechnung öffnen',
  toConstructionTip: (trade: string) => `Auftrag, Aufmaß, Nachträge und Rechnungen des Gewerks ${trade}. Die Kostenverfolgung gilt für das ganze Projekt.`,
  oldState: 'alter Abrechnungsstand in diesem Workflow',
  oldStateTip: 'Er zieht beim ersten Öffnen des Workflows Abrechnung dorthin um.',
  noTrade: 'kein Gewerk',
  noTradeTip: 'Eine Abrechnung gehört zu einem Gewerk.',
  mirrorInExport: 'Preisspiegel gehört in den Workflow Vergabe',
  mirrorInExportTip: 'seit November 2026; dieser hier läuft weiter, wie er ist',
  // Aufmaß
  measurementTitle: 'Aufmaß',
  loadMeasurement: 'Aufmaß laden (DA11, Excel, CSV)',
  measurementNew: 'neues Aufmaß',
  measurementName: 'Name des Aufmaßes',
  measurementDa11: 'als DA11',
  measurementCharset: 'Zeichensatz der DA11-Datei',
  removeMeasurement: 'entfernen',
  approaches: (n: number, open: number) => `${n} Rechenansätze${open ? ` · ${open} ohne Ergebnis` : ''}`,
  oz: 'OZ',
  erlaeuterung: 'Erläuterung',
  approach: 'Rechenansatz (z. B. 12,5 * 2,75)',
  faktor: 'Anzahl',
  abzug: 'Abzug',
  result: 'Ergebnis',
  approachAdd: 'Ansatz hinzufügen',
  withoutResult: 'kein Ergebnis',
  sumPerOz: 'Summe je OZ',
  estimated: 'Schätzmenge',
  unvollstaendig: 'unvollständig',
  // Column check
  assignmentTitle: (file: string) => `Spalten prüfen: ${file}`,
  assignmentTip: 'Vorgeschlagen aus den Überschriften. Erst übernehmen, wenn jede Spalte stimmt — eine Menge in der falschen Spalte ist eine falsche Rechnung.',
  fields: { oz: 'OZ', menge: 'Menge', ausdruck: 'Rechenansatz', erlaeuterung: 'Erläuterung', faktor: 'Anzahl', abzug: 'Abzug', einheit: 'Einheit' },
  noColumn: '— keine —',
  adopt: 'übernehmen',
  discard: 'verwerfen',
  // Check
  checkTitle: 'Aufmaßprüfung',
  agreementQuantity: 'Vertragsmenge',
  measuredQuantity: 'Aufmaß',
  deviation: 'Abweichung',
  finding: 'Befund',
  quantitiesBand: 'Mengenband (±%)',
  findings: { ok: 'im Band', mehrmenge: 'Mehrmenge', mindermenge: 'Mindermenge', ohneAufmass: 'kein Aufmaß', ohneVertragsmenge: 'keine Vertragsmenge', unvollstaendig: 'unvollständig', nichtImVertrag: 'nicht im Vertrag' },
  // Nachträge
  changeOrderTitle: 'Nachträge',
  changeOrderNew: 'neuer Nachtrag',
  changeOrderNumber: 'Nr. (z. B. NT 01)',
  changeOrderTitleField: 'Bezeichnung',
  cause: 'Ursache',
  status: 'Status',
  statusReason: 'Grund des Statuswechsels',
  setStatus: 'Status setzen',
  positionAdd: 'Position hinzufügen',
  shortText: 'Kurztext',
  einheit: 'Einheit',
  menge: 'Menge',
  ep: 'EP angeboten',
  referenceOz: 'Bezug (OZ im Vertrag)',
  epChecked: 'EP geprüft',
  reason: 'Grund',
  agreementEp: 'Vertrags-EP',
  reference: 'Preisdatenbank',
  offered: 'angeboten',
  checked: 'geprüft',
  unchecked: (n: number) => `${n} Position(en) ungeprüft`,
  // Rechnungen
  invoiceTitle: 'Rechnungsprüfung',
  invoiceNew: 'neue Rechnung',
  invoiceNumber: 'Nr. (z. B. 1. AR)',
  end: 'Schlussrechnung',
  requested: 'angefordert netto (kumuliert)',
  measurementsTheInvoice: 'Aufmaße dieser Rechnung',
  ticked: 'geprüft',
  correction: 'Menge korrigieren',
  correctionReason: 'Grund der Korrektur',
  service: 'Leistung netto, kumuliert',
  before: 'abzüglich frühere Rechnungen',
  retention: 'Einbehalt',
  payableNet: 'zahlbar netto',
  vat: 'Umsatzsteuer',
  payableGross: 'zahlbar brutto',
  cashDiscount: 'Skonto (nicht abgezogen)',
  difference: 'Forderung − geprüft',
  release: 'als geprüft abschließen',
  checkedAt: (amount: string) => `geprüft: ${amount} netto`,
  notSet: 'nicht gesetzt',
  // Werte
  valueTitle: 'Werte dieser Vergabe',
  valueVat: 'Umsatzsteuer %',
  valueRetention: 'Einbehalt %',
  valueCashDiscount: 'Skonto %',
  budget: 'Budget netto (€)',
  kg: 'Kostengruppe',
  confirmed: 'bestätigt',
  preset: 'default, vom Planer zu bestätigen',
  empty: 'leer — nicht angewendet',
  // Kosten
  costsTitle: 'Kostenverfolgung',
  // Leistungsstand aus Bauablauf-Studio (bauablauf-kosten/1)
  serviceTitle: 'Leistungsstand aus Bauablauf-Studio',
  // Dezent, ohne Datum, fällt mit der nächsten 0.1.x weg.
  constructionSequenceHint: 'Liest Dateien aus Bauablauf-Studio (learnbymaking.com/bauablauf)',
  readService: 'Leistungsmeldung lesen (JSON) …',
  readServiceTip: 'Wie weit die Arbeit je Position ist, aus dem Modell und den gemeldeten Ist-Werten. Steht neben dem LV: keine LV-Menge und kein Aufmaß; abgerechnet wird nach Aufmaß.',
  serviceNoJson: (file: string) => `${file}: keine JSON-Datei.`,
  serviceNotFound: (file: string) => `${file}: keine Leistungsmeldung (bauablauf-kosten/1).`,
  serviceNo: 'noch keine Leistungsmeldung',
  serviceNoTip: 'Den Plan aus Bauablauf-Studio im Terminplan lesen oder hier die Datei wählen.',
  serviceWithoutAgreement: 'kein Auftrags-LV',
  serviceWithoutAgreementTip: 'Die Meldung wird über Los und OZ dem Auftrag zugeordnet.',
  serviceState: (cutoffDate: string, base: string | null) => `Stand ${cutoffDate}${base ? ` · Soll nach Basisplan „${base}“` : ' · ohne Basisplan: Soll nach aktuellem Plan'}`,
  serviceSum: (value: string) => `Leistungswert bis Stichtag: ${value}`,
  serviceColumns: { oz: 'OZ', kurztext: 'Kurztext', einheit: 'Einheit', lvMenge: 'LV-Menge', sollMenge: 'Soll bis Stichtag', istMenge: 'gebaut', prozent: '%', leistungswert: 'Leistungswert' },
  priceFromFile: 'EP aus der Datei (Auftrag ohne EP)',
  timelineTitle: 'Zeitachse (Mittelabfluss je Woche, kumuliert)',
  timelineColumns: { kw: 'KW', bis: 'bis', sollBasis: 'Soll (Basisplan)', sollAktuell: 'Soll (aktuell)', ev: 'Leistungswert', ac: 'Ist-Kosten' },
  columns: { name: 'Vergabe', budget: 'Budget', auftrag: 'Auftrag', ntBeauftragt: 'NT beauftragt', ntOffen: 'NT offen', prognose: 'Prognose', abgerechnet: 'abgerechnet', abweichung: 'Prognose − Budget' },
  download: 'herunterladen',
  format: { xlsx: 'Excel', pdf: 'PDF', csv: 'CSV' },
};

/** „Wiederherstellen“ after a reload (NB2), plain German. */
export const TEXTS_RECOVERY = {
  title: 'Nicht gespeicherte Arbeit',
  offer: (name: string, day: string, time: string) => `„${name}“ · Sicherung vom ${day}, ${time} Uhr`,
  restore: 'Wiederherstellen',
  discard: 'Verwerfen',
  unreadable: 'Sicherung nicht lesbar, nicht geladen',
  restored: (name: string) => `„${name}“ wiederhergestellt. Noch nicht gespeichert.`,
  notRestored: 'Die Sicherung ließ sich nicht wiederherstellen; nichts wurde geladen.',
  discarded: 'Sicherung verworfen.',
};

export const TEXTS: SharedTexts = {
  construction: TEXTS_CONSTRUCTION,
  priceDatabase: TEXTS_PRICE_DATABASE,
  costs: TEXTS_COSTS,
  sourceValues: TEXTS_SOURCE_VALUES,
  history: TEXTS_HISTORY,
  structure: TEXTS_STRUCTURE,
  positionWindow: TEXTS_POSITION_WINDOW,
  ai: TEXTS_AI,
  ava: TEXTS_AVA,
  filing: TEXTS_FILING,
  dates: TEXTS_DATES,
  converter: TEXTS_CONVERTER,
  bim: TEXTS_BIM,
  ifcView: TEXTS_IFC_VIEW,
  modelList: TEXTS_MODEL_LIST,
  adopt: TEXTS_ADOPT,
  lvComparison: TEXTS_LV_COMPARISON,
  referencePositions: TEXTS_REFERENCE_POSITIONS,
  textEditor: TEXTS_TEXT_EDITOR,
  blockText: TEXTS_BLOCK_TEXT,
  awardSchedule: TEXTS_AWARD_SCHEDULE,
  create: TEXTS_CREATE,
  overview: TEXTS_OVERVIEW,
  node: TEXTS_NODE,
  projectGraph: TEXTS_PROJECT_GRAPH,
  window: TEXTS_WINDOW,
  blockSteps: TEXTS_BLOCK_STEPS,
  blockFlow: TEXTS_BLOCK_FLOW,
  transitMap: TEXTS_TRANSIT_MAP,
  results: TEXTS_RESULTS,
  refresh: TEXTS_REFRESH,
  lvStands: TEXTS_LV_STANDS,
  estimates: TEXTS_ESTIMATES,
  workflowTabs: TEXTS_WORKFLOW_TABS,
  properties: TEXTS_PROPERTIES,
  post: TEXTS_POST,
  projectPages: TEXTS_PROJECT_PAGES,
  quantityFan: TEXTS_QUANTITY_FAN,
  items: TEXTS_ITEMS,
  trackPages: TEXTS_TRACK_PAGES,
  formSheets: TEXTS_FORM_SHEETS,
  assignment: TEXTS_ASSIGNMENT,
  level: TEXTS_LEVEL,
  phases: TEXTS_PHASES,
  lvTable: TEXTS_LV_TABLE,
  positionView: TEXTS_POSITION_VIEW,
  planviewer: TEXTS_PLANVIEWER,
  tips: TIP_WORDS,
  planTips: TEXTS_PLAN_TIPS,
  assumptions: TEXTS_ASSUMPTIONS,
  palette: TEXTS_PALETTE,
  ownSettings: TEXTS_OWN_SETTINGS,
  recovery: TEXTS_RECOVERY,
  bidComparison: {
    title: 'Preisspiegel',
    bidder: 'Name des Bieters',
    chooseBid: 'Angebot wählen (X84)',
    loaded: (file) => `${file} geladen`,
    offersTitle: 'Angebote und Bieter',
    offersNone: 'noch keine Angebote',
    offersNoneTip: 'an IN die Angebote (X84) laden und ihren Steckern die Verwendung Angebot geben, dem ausgeschriebenen LV die Verwendung Ausschreibungs-LV',
    offerTip: 'Name des Bieters, wie er im Preisspiegel steht; leer: der Name aus der Datei',
    offerRenamed: (file, name) => (name ? `${file}: Bieter „${name}“` : `${file}: Name aus der Datei`),
    oz: 'OZ',
    shortText: 'Kurztext',
    quantity: 'Menge',
    estimatedPrice: 'Schätzpreis',
    budgetPrice: 'Budget',
    referencePrice: 'Preisdatenbank',
    statistics: 'Min · Median · Max',
    mittel: 'Mittel',
    missing: 'fehlt',
    noPrices: 'noch keine Preise',
    withoutPrice: (n) => `${n} ohne Preis`,
    withoutQuantity: (n) => `${n} ohne Menge`,
    estimatedSum: 'Schätzsumme',
    budgetSum: 'Budgetsumme',
    notable: 'auffällig',
    min: 'min',
    max: 'max',
    band: 'Ausreißerband',
    bandCount: (n) => `${n} auffällig`,
    ratingTitle: 'Rangfolge',
    rank: 'Rang',
    sum: 'nachgerechnete Summe',
    distance: 'Abstand zum Ersten',
    notOrdered: 'nicht gereiht',
    discount: 'Nachlass',
    ratingSum: 'Wertungssumme',
    cashDiscount: 'Skonto',
    cashDiscountTip: 'Die Rangfolge vergleicht die Wertungssumme nach Nachlass. Skonto steht nur daneben und ist nicht eingerechnet.',
    discountTitle: 'Nachlass und Skonto je Angebot (von Hand)',
    discountColumn: { prozent: 'Nachlass %', betrag: 'Nachlass €', skontoProzent: 'Skonto %', skontoTage: 'Skonto Tage' },
    discountField: (field, bidder) => `${{ prozent: 'Nachlass %', betrag: 'Nachlass €', skontoProzent: 'Skonto %', skontoTage: 'Skonto Tage' }[field]} ${bidder}`,
    missingPrice: (bidder, n) => `⚠ ${bidder}: ${n} Preis${n === 1 ? '' : 'e'} fehlt — Angebot unvollständig, nicht gereiht`,
    ofWhichAssignment: (n) => ` (davon ${n} mit Zuordnung zu prüfen)`,
    substituteQuestion: 'Rangprüfung mit Ersatzpreisen …',
    substituteTip: 'Nur zur Prüfung, ob sich die Bieterreihenfolge ändert. Die Ersatzpreise ändern kein Angebot, werden nicht gespeichert und gehen in keine Ausgabe.',
    substituteRule: 'Ersatzpreis',
    substituteRules: { hoechster: 'höchster Preis im Bieterfeld', mittel: 'Mittelwert der anderen Bieter', hand: 'von Hand' },
    substituteInsert: 'Ja, Ersatzpreise einsetzen und Reihung prüfen',
    discardSubstitute: 'Ersatzpreise verwerfen',
    substituteTitle: 'Reihung mit Ersatzpreisen (nur Prüfung)',
    substitutePriceOf: (oz, bidder) => `Ersatzpreis ${oz} ${bidder}`,
    substituteRow: (oz, shortText, bidder, price) => `⚠ Ersatzpreis ${oz} ${shortText}, ${bidder}: ${price}`,
    substituteNo: (oz, bidder) => `⚠ ${oz}, ${bidder}: kein Ersatzpreis · ungereiht`,
    substituteNoTip: 'kein anderer Bieter hat einen Preis, nichts eingetragen',
    substituteChanges: (r) => `Die Reihenfolge ändert sich: ${r}.`,
    substituteStays: (r) => `Die Reihenfolge der vollständigen Angebote bleibt: ${r}.`,
    displayTitle: 'Anzeige',
    display: {
      mittel: 'Mittelwert',
      minMax: 'niedrigsten und höchsten EP markieren',
      ausreisser: 'Ausreißer markieren',
      budget: 'Budgetpreis',
      referenz: 'Preise aus der Preisdatenbank',
    },
    referenceBand: 'Band um Schätz-, Budget- und Referenzpreis (±%)',
    referenceBandTip: 'Ein EP außerhalb gilt als auffällig gegenüber der Schätzung. Leer: nicht angewendet.',
    referenceBandEmpty: 'leer — nicht angewendet',
    confirmed: 'bestätigt',
    preset: 'Vorgabe',
    referenceOn: 'Preise aus der Preisdatenbank vergleichen',
    referenceTip: 'Je Position der Median früherer eigener Preise mit gleicher Einheit und ähnlichem Text — wie bei den Schätzpreisen.',
    sinceYear: 'nur Preise ab Jahr',
    index: (year) => `ältere Preise auf ${year} indexieren`,
    indexState: (state) => `${state} (Werkzeug Preisdatenbank)`,
    loadBudget: 'Budget laden (GAEB oder Tabelle mit OZ und EP)',
    removeBudget: 'Budget entfernen',
    budgetTip: 'Das Budget ist kein Angebot: es steht neben den Preisen und geht nie in die Preisdatenbank.',
    budgetLoaded: (file) => `Budget: ${file}`,
    outlierTitle: 'Ausreißer',
    noOutlier: 'Keine Ausreißer.',
    comparedWith: 'verglichen mit',
    referenceValue: 'Bezugswert',
    deviation: 'Abweichung',
    finding: 'Befund',
    referenceName: { feld: 'Bieterfeld (Median)', schaetzung: 'Schätzpreis', budget: 'Budgetpreis', referenz: 'Preisdatenbank' },
    printTitle: 'Drucken und weitergeben',
    printKind: { spiegel: 'ganzer Preisspiegel', ausreisser: 'nur Ausreißer' },
    printLayout: 'Drucklayout',
    layout: { ava: 'wie aus der AVA gewohnt', eigen: 'eigenes Layout' },
    columns: {
      menge: 'Menge',
      schaetzpreis: 'Schätzpreis',
      budget: 'Budgetpreis',
      referenz: 'Preisdatenbank',
      gp: 'GP je Bieter',
      abweichung: 'Abweichung',
      statistik: 'Min · Median · Max',
      mittel: 'Mittelwert',
      hinweise: 'Hinweise',
    },
    printBidder: 'Bieter',
    markersMinMax: 'min / max markieren',
    markerOutlier: 'Ausreißer markieren',
    printRating: 'Rangfolge',
    format: { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' },
    download: 'herunterladen',
    inDatabase: 'Angebote in die Preisdatenbank übernehmen',
    inDatabaseTip:
      'Nach jedem Lauf gehen die Preise dieser Angebote mit Projekt, Gewerk und Bieter in die eigene Preisdatenbank; dieselbe Datei zählt nur einmal.',
    adoptNow: 'jetzt übernehmen',
  },
};

/**
 * A text set in lower case, for a layout whose voice is lower case (Reiter): every string and
 * every string a function returns. What a function is *given* — a bidder, a file name, a
 * placeholder like {Submission}, a value from a list — passes through as data: it is lowered
 * only where the function changed it beyond recognition (then the whole result is lowered).
 */
export function inLowerCase<T>(t: T): T {
  if (typeof t === 'string') return t.toLocaleLowerCase('de-DE') as T;
  if (typeof t === 'function') {
    const f = t as (...a: unknown[]) => unknown;
    return ((...a: unknown[]) => {
      // Each string argument is replaced by a marker no lower-casing touches, the template is
      // lowered, and the arguments go back in as they were.
      // Long enough that a function cutting its argument cuts the marker too.
      const marker = (i: number) => `\u0001wert-${i}-unverändert\u0001`;
      const withMarkers = f(...a.map((x, i) => (typeof x === 'string' ? marker(i) : x)));
      if (typeof withMarkers !== 'string') return inLowerCase(f(...a));
      const stringArgs = a.map((x, i) => [x, i] as const).filter(([x]) => typeof x === 'string');
      if (!stringArgs.every(([, i]) => withMarkers.includes(marker(i)))) return inLowerCase(f(...a));
      let text = withMarkers.toLocaleLowerCase('de-DE');
      for (const [x, i] of stringArgs) text = text.split(marker(i)).join(x as string);
      return text;
    }) as T;
  }
  if (t && typeof t === 'object') {
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, inLowerCase(v)])) as T;
  }
  return t;
}
