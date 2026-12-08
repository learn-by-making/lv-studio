import type { PrintLayout, PrintColumns } from '@lv-studio/rueckimport';
import { TEXTS_FILING } from './pages/texts-filing.js';
import { TEXTS_AVA } from './pages/texts-ava.js';
import { TEXTS_BIM } from './pages/texts-bim.js';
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
import { TEXTS_ITEMS } from './pages/texts-items.js';
import { TEXTS_TRACK_PAGES } from './pages/texts-track-pages.js';
import { TEXTS_DATES } from './pages/texts-dates.js';
import { TEXTS_OVERVIEW } from './dock/texts-overview.js';
import { TEXTS_CONVERTER } from './pages/texts-converter.js';
import { TEXTS_PROJECT_GRAPH } from './dock/texts-project-graph.js';
import { TEXTS_TRANSIT_MAP } from './dock/texts-transit-map.js';
import { TEXTS_WORKFLOW_TABS } from './dock/texts-workflow-tabs.js';
import { TEXTS_WINDOW } from './dock/texts-window.js';
import { TEXTS_PROPERTIES } from './dock/texts-properties.js';
import { TEXTS_RESULTS } from './dock/texts-results.js';
import { TEXTS_REFRESH } from './dock/texts-refresh.js';
import { TEXTS_ESTIMATES } from './dock/texts-estimates.js';
import { TEXTS_OWN_SETTINGS } from './own-settings/texts-own-settings.js';
// A type only: the standalone Wandler loads this file and must not load the workflow package.
import type { StationGroup } from '@lv-studio/workflow';

/** The word of each station group, and `ohne` for the stations without one. */
export type StationGroupWords = Readonly<Record<StationGroup | 'ohne', string>>;

/**
 * The German words: the model's labels (`STATION_GROUP_LABEL`, `NO_STATION_GROUP_LABEL`), shown by a
 * layout that gives no words of its own. Written out here, not imported (see above); texts.test.ts keeps them equal.
 */
export const TEXTS_STATION_GROUPS: StationGroupWords = { eingang: 'Eingang', uebersetzt: 'übersetzt', arbeit: 'Arbeit', ausgabe: 'Ausgabe', ohne: 'ohne Gruppe' };

/** The word for `group` (null: the stations without one) in the layout's texts, else the German label. */
export function stationGroupWord(texts: { stationGroups?: StationGroupWords }, group: StationGroup | null): string {
  return (texts.stationGroups ?? TEXTS_STATION_GROUPS)[group ?? 'ohne'];
}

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
  /** The Fahrplan as a transit map and as a tree. */
  transitMap: typeof TEXTS_TRANSIT_MAP;
  /** Result files, ⤓ and „alles herunterladen“, file names, tiles and the file preview (C/D). */
  results: typeof TEXTS_RESULTS;
  refresh: typeof TEXTS_REFRESH;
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
  /** Begründete Annahmen und ihr Register. */
  assumptions: typeof TEXTS_ASSUMPTIONS;
  /** Die Palette: eigene Workflows und Phasen außerhalb eines Projekts. */
  palette: typeof TEXTS_PALETTE;
  /** Eigene Einstellungen: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank (KA2.7). */
  ownSettings: typeof TEXTS_OWN_SETTINGS;
  /**
   * The words of the four station groups and of the stations without one: the frame says
   * `input`, `data`, `work`, `output`. A layout that gives none shows the German labels of the model
   * (`stationGroupWord`).
   */
  stationGroups?: StationGroupWords;
  bidComparison: {
    title: string;
    lead: string;
    bidder: string;
    chooseBid: string;
    loaded: (file: string) => string;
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
    cashDiscountHint: string;
    discountTitle: string;
    discountField: (field: 'prozent' | 'betrag' | 'skontoProzent' | 'skontoTage', bidder: string) => string;
    discountColumn: Record<'prozent' | 'betrag' | 'skontoProzent' | 'skontoTage', string>;
    substituteQuestion: string;
    substituteLead: string;
    substituteRule: string;
    substituteRules: Record<'hoechster' | 'mittel' | 'hand', string>;
    substituteInsert: string;
    discardSubstitute: string;
    substituteTitle: string;
    substitutePriceOf: (oz: string, bidder: string) => string;
    substituteRow: (oz: string, shortText: string, bidder: string, price: string) => string;
    substituteNo: (oz: string, bidder: string) => string;
    substituteChanges: (order: string) => string;
    substituteStays: (order: string) => string;
    // Settings
    displayTitle: string;
    display: Record<keyof BidComparisonDisplay, string>;
    referenceBand: string;
    referenceBandLead: string;
    referenceBandEmpty: string;
    confirmed: string;
    preset: string;
    referenceOn: string;
    referenceLead: string;
    sinceYear: string;
    index: (year: number) => string;
    /** The chain in one line (from `indexStand()` of the package), in the layout's voice. */
    indexState: (state: string) => string;
    // Budget
    loadBudget: string;
    removeBudget: string;
    budgetLead: string;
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
    inDatabaseLead: string;
    adoptNow: string;
  };
}

/** Formblätter, plain German. */
/** Proposed pairs of a returned file, plain German. */
export const TEXTS_ASSIGNMENT = {
  title: (n: number) => `Zuordnung prüfen (${n})`,
  lead: 'Diese Positionen der Datei passen nicht sicher: umnummeriert und über den Kurztext gefunden, oder gleiche OZ mit umgeschriebenem Text. Erst nach „bestätigen“ zählt ihr Preis bzw. werden sie übernommen. Die Antwort wird mit dem Projekt gespeichert und gilt beim nächsten Rücklauf derselben Position wieder.',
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
  collapse: (n: number) => (n === 1 ? '1 Baustein zusammenklappen' : `${n} Bausteine zusammenklappen`),
  nameQuestion: 'Name des Workflow-Knotens',
  namePreset: 'Workflow',
  into: 'hineinsteigen',
  expand: 'aufklappen',
  selection: (n: number) => `${n} ausgewählt (Umschalt-Klick wählt dazu)`,
  clearSelection: 'Auswahl aufheben',
  collapsed: (name: string) => `Workflow-Knoten „${name}“ angelegt`,
  expanded: (name: string) => `„${name}“ aufgeklappt`,
  inside: (n: number) => `${n} ${n === 1 ? 'Baustein' : 'Bausteine'} innen · Doppelklick steigt hinein`,
  openPage: 'Seite öffnen',
  openPageWindow: 'im eigenen Fenster',
  noPage: 'keine eigene Station in diesem Workflow – Einstellungen hier im Baukasten',
  search: 'Baustein auf allen Ebenen suchen',
  noHit: 'kein Baustein mit diesem Namen',
  moreHit: (n: number) => `und ${n} weitere – genauer suchen`,
  jumped: (block: string, level: string) => `„${block}“ in „${level}“`,
};

export const TEXTS_FORM_SHEETS = {
  local: 'Die Formblätter und eigenen Felder liegen nur in diesem Browser. Für Sicherung und Team: als Datei sichern und in den Büroordner legen. Die Werte gehören zum Projekt.',
  example: 'Beispiel – erfundene Formblätter, kein amtliches Formular, wird nicht gespeichert.',
  showExample: 'Beispiel ansehen',
  exampleBack: 'zurück zu den eigenen Formblättern',
  backUpFile: 'als Datei sichern',
  readFile: 'Datei einlesen',
  numbers: (f: number, e: number) => `${f} Formblätter · ${e} eigene Felder`,
  noProject: 'Kein Gewerk geöffnet: Datenliste und Prüfliste gehören zu einer Vergabe. Die Formblätter selbst lassen sich hier verwalten.',
  // Datenliste
  dataTitle: 'Datenliste dieser Vergabe',
  dataLead: 'Jede Angabe steht einmal hier und füllt jedes Formblatt, das nach ihr fragt. Leer bleibt leer – kein Formblatt bekommt einen erfundenen Wert.',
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
  listsLead:
    'Listen mit den wichtigsten Projektdaten, Terminlisten je Gewerk, Prüflisten einer Vergabe … lassen sich einlesen (Excel oder CSV). Die Spalten werden wie in „Listen → LV" analysiert und werden Platzhalter wie {Submission} – für Formeln und Formblätter.',
  readList: 'eigene Liste einlesen',
  noLists: 'Noch keine eigene Liste eingelesen.',
  listDetails: (n: number) => `Angaben (${n})`,
  listTable: (n: number) => `Tabelle mit ${n} Zeile${n === 1 ? '' : 'n'}`,
  listKey: 'Zeile über Spalte',
  listNo: '— keine —',
  listRow: 'Zeile',
  listAutomatic: 'automatisch',
  listRowWord: (n: number, text: string) => `Zeile ${n}: ${text}`,
  // Projektdatenblatt
  datasheetTitle: 'Projektdatenblatt',
  datasheetLead: 'Die Datenliste als eigene Liste – mit Wert, Platzhalter und Herkunft. Gruppen abwählen, um nur einen Teil auszugeben.',
  datasheetGroup: (g: string) => `${g}: ins Projektdatenblatt`,
  // Formblätter und Editor
  formTitle: 'Formblätter',
  formLead: 'Ein Formblatt sagt je Feld, woher sein Wert kommt. Aus einem ausfüllbaren PDF werden die Felder gelesen und nach dem Namen zugeordnet – als Vorschlag.',
  noFormSheets: 'Noch keine Formblätter. Ein ausfüllbares PDF einlesen oder ein Formblatt von Hand anlegen.',
  readPdf: 'PDF-Formular einlesen',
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
  formulaHint: 'Beispiele: {Bauvorhaben}, {Bauort} · = {lvNetto} * 1,19 · = {Angebotsfrist} + 30. Fehlt ein Wert, bleibt das Feld leer.',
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
  pdfProposed: 'Nur bestätigte Zuordnungen werden ins PDF geschrieben.',
  format: { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' },
  // Prüfliste
  checkTitle: 'Prüfliste dieser Vergabe',
  checkLead: 'Welche Formblätter zu dieser Vergabe gehören. Vollständige werden zum Abhaken vorgeschlagen; abgehakt wird von Hand, und eine spätere Änderung eines Werts wird gemeldet.',
  belongsAdd: 'gehört zu dieser Vergabe',
  noInBundle: 'Noch kein Formblatt für diese Vergabe ausgewählt.',
  checkColumns: { formSheet: 'Formblatt', state: 'Stand', hint: 'Hinweis', action: '' },
  abhaken: 'abhaken',
  removeTick: 'Haken entfernen',
  checklist: 'Prüfliste',
};

/** „Neue Quellwerte", plain German. */
export const TEXTS_SOURCE_VALUES = {
  title: (n: number) => `${n} neue${n === 1 ? 'r' : ''} Quellwert${n === 1 ? '' : 'e'}`,
  from: (file: string) => `seit ${file}`,
  lead: 'Was sich mit der neuen Quelle bewegt hat. Bestätigen nimmt es nur zur Kenntnis; die Werte stehen schon im LV, Werte von Hand bleiben und werden zu Konflikten in ihrer Zeile.',
  fieldChoice: 'Feld',
  fields: { all: 'alle Felder', quantity: 'Menge', unit: 'Einheit', shortText: 'Kurztext', longText: 'Langtext', position: 'Position' },
  count: (n: number) => `${n} Änderung${n === 1 ? '' : 'en'}`,
  all: 'alle bestätigen',
  confirmTitle: 'Titel bestätigen',
  confirm: 'bestätigen',
  newPosition: 'neu',
  omitted: 'entfallen',
  columns: { oz: 'OZ', shortText: 'Kurztext', field: 'Feld', before: 'vorher', fresh: 'neu aus Quelle', difference: 'Differenz', action: '' },
  emptyField: 'Keine unbestätigten Änderungen in diesem Feld.',
  no: 'Alle Quellwerte bestätigt. Eine neue Fassung einer Quelle zeigt hier, was sich geändert hat.',
  end: 'Vergleich beenden',
  hint: 'Bestätigen heißt: gesehen. Die Werte stehen schon im LV; nichts wird zurückgeschrieben.',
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
  proposalsLead:
    'Was eine KI vorgeschlagen hat: aus dem Chat, aus der Vorschlagsdatei des MCP-Helfers (Claude) oder über dessen Live-Verbindung. Nichts davon ist im Projekt, bevor es hier einzeln angenommen wird; Annehmen und Ablehnen laufen als Befehle eines Menschen und stehen im Protokoll. Eine Datei wird beim Einlesen erneut geprüft wie jede fremde Eingabe.',
  openN: (n: number) => `${n} offen`,
  decidedN: (n: number) => `${n} entschieden`,
  onlyOpen: 'nur offene',
  no: 'Keine offenen Vorschläge.',
  chooseFile: 'Vorschlagsdatei wählen',
  readNew: (name: string) => `${name} neu lesen`,
  dismissed: 'abgewiesen',
  live: 'Live-Verbindung zum MCP-Helfer · nicht getestet',
  liveLead:
    'Adresse und Token aus der Datei <projekt>.mcp-verbindung.json des Helfers. Nur 127.0.0.1 oder localhost; der Token bleibt in dieser Seite. Ob eine Seite aus file:// den Helfer erreicht, ist noch nicht auf beiden Rechnern getestet.',
  connectionFile: 'Verbindungsdatei des Helfers wählen',
  connectionUnreadable: 'Die Verbindungsdatei enthält keine Adresse mit Token.',
  address: 'Adresse',
  token: 'Token',
  connect: 'verbinden',
  separate: 'trennen',
  liveState: { verbindet: 'verbindet …', verbunden: 'verbunden', unterbrochen: 'unterbrochen, versucht es erneut' },
  liveError: (reason: string) => `nicht erreicht: ${reason}`,
  onlyLocal: 'Nur eine Adresse auf diesem Rechner (127.0.0.1 oder localhost).',
  withSchema: 'Adresse vollständig angeben, mit http:// davor.',
  // the chat
  chatEmpty:
    'Fragen oder Aufträge, z. B. „kürze den Kurztext von 1.01.0010" oder „zeige die Konflikte". Die KI liest und schlägt vor; ändern kann sie nichts.',
  ollamaOn: (url: string, model: string) => `KI lokal über ${url} (${model})`,
  mockOn: 'Regel-Probe ohne Modell (Eval-Grundlinie); KI lokal erst mit eingetragener Adresse',
  addressNotUsed: (url: string) => `Adresse „${url}" nicht genutzt; es antwortet die Regel-Probe ohne Modell`,
  foreign: 'Diese Adresse ist weder dieser Rechner noch das Büronetz.',
  adjust: 'KI lokal einstellen',
  adjustLead: 'Adresse eines Ollama-Dienstes auf diesem Rechner oder im Büronetz, mit http:// davor, und das Modell. Leer: es antwortet die Regel-Probe.',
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
  guardrails: 'Die KI arbeitet nur über die Befehle von LV-Studio: sie liest und schlägt vor, sie ändert keine Menge, exportiert nichts und löscht nichts.',
  // the command palette (Strg+K)
  palette: 'Befehle',
  paletteSearch: 'Befehl suchen …',
  execute: 'ausführen',
  back: 'zurück',
  required: 'Pflichtfeld',
  classes: { lesen: 'lesen', vorschlagen: 'vorschlagen', aendern: 'ändern' } as Record<string, string>,
  noCommand: 'Kein Befehl gefunden.',
};

/** The Positionsfenster (Stapel's Fokus, later the Lebenslauf), plain German. */
export const TEXTS_POSITION_WINDOW = {
  pricing: 'Preisermittlung',
  pricingLead: 'Nur für dich: woher der Einheitspreis kommt. Wird mit dem Projekt gespeichert und nie exportiert — weder GAEB noch PDF, Tabelle oder AVA.',
  pricingEmpty: 'Noch nichts festgehalten. Ein übernommener Schätzpreis, ein EP von Hand und deine Notizen erscheinen hier.',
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
  withoutCalculationPath: 'Von Hand angelegt, keine Rechnung dahinter.',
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
  noHistory: 'Kein Eintrag im Protokoll für diese Position.',
};

/** The visible undo history, plain German. */
export const TEXTS_HISTORY = {
  title: 'Rückgängig',
  lead: (limit: number) =>
    `Die Änderungen am LV, neueste oben. Ein Klick nimmt alles bis zu diesem Schritt zurück (wie mehrmals Strg+Z) oder holt es wieder (Strg+Y). Das Projekt behält die letzten ${limit} Schritte, auch nach Speichern und Öffnen.`,
  empty: 'Noch keine Änderung am LV, die sich zurücknehmen ließe.',
  undoable: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} zurücknehmbar`,
  repeatable: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} wiederholbar`,
  columns: { time: 'Zeit', step: 'Schritt', action: '' },
  untilHereBack: 'bis hier zurück',
  untilHereBefore: 'bis hier wiederholen',
  backReported: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} zurückgenommen`,
  beforeReported: (n: number) => `${n} Schritt${n === 1 ? '' : 'e'} wiederholt`,
  hint: 'Zurücknehmen ändert nur das LV. Das Protokoll bleibt vollständig: Jeder Schritt zurück steht dort als eigene Zeile.',
};

/** Gliederung (Titel, Untertitel) and Nummerierung (OZ-Maske, Schritt, neu nummerieren), plain German. */
export const TEXTS_STRUCTURE = {
  title: 'Gliederung und Nummerierung',
  lead: 'Titel und Untertitel des LV anlegen, umbenennen, verschieben; die OZ-Maske, den Schritt und das Neunummerieren als Projekteinstellung.',
  outlineTitle: 'Gliederung',
  empty: 'Noch kein Titel im LV.',
  columns: { oz: 'Nr.', name: 'Bezeichnung', positions: 'Positionen', actions: '' },
  nameOf: (key: string) => `Bezeichnung von ${key}`,
  up: 'nach oben',
  down: 'nach unten',
  addSub: 'Untertitel anlegen',
  remove: 'löschen',
  newTitleName: 'Bezeichnung des neuen Titels',
  newTitle: 'Titel anlegen',
  newSubName: (key: string) => `Bezeichnung des neuen Untertitels unter ${key}`,
  newTitleDefault: 'Neuer Titel',
  newSubDefault: 'Neuer Untertitel',
  maskTitle: 'Nummerierung (Projekteinstellung)',
  maskLead: 'Wie eine OZ aufgebaut ist. Das gilt für neue und neu nummerierte OZ; die vorhandenen ändern sich erst mit „Neu durchnummerieren“.',
  levels: 'Ebenen',
  levelOptions: {
    T: 'Titel, Position (2 Ebenen)',
    LT: 'Los, Titel, Position (3 Ebenen)',
    TU: 'Titel, Untertitel, Position (3 Ebenen)',
    LTU: 'Los, Titel, Untertitel, Position (4 Ebenen)',
  },
  digitsLot: 'Stellen Los',
  digitsTitle: 'Stellen Titel',
  digitsSub: 'Stellen Untertitel',
  digitsPosition: 'Stellen Position',
  step: 'Schritt zwischen Positionen',
  stepOptions: { '1': '1er', '10': '10er' },
  example: (oz: string) => `Beispiel: ${oz}`,
  autoMove: 'Beim Verschieben automatisch neu nummerieren',
  autoMoveLead: 'Aus: eine verschobene Position nimmt die nächste freie Nummer, die anderen bleiben. An: der Titel wird danach neu nummeriert. Feste OZ bleiben immer.',
  subtitlesInUse: 'Das LV hat Untertitel; die Maske braucht die Untertitel-Ebene.',
  digitsRange: 'Stellen: eine Zahl von 1 bis 6.',
  renumberTitle: 'Neu durchnummerieren',
  renumberLead: 'Nummeriert das ganze LV nach der Maske neu, Titel eingeschlossen. Feste OZ bleiben. Mit Rückgängig zurücknehmbar.',
  renumberStep: 'Schritt',
  renumberDo: 'Neu durchnummerieren',
} as const;

/** The Preisdatenbank words, plain German; Reiter passes them through `inLowerCase`. */
export const TEXTS_PRICE_DATABASE = {
  numbers: (q: number, p: number, pr: number, b: number) =>
    `${q} Quelle${q === 1 ? '' : 'n'} · ${p} Preis${p === 1 ? '' : 'e'} · ${pr} Projekt${pr === 1 ? '' : 'e'} · ${b} beauftragt`,
  empty: 'Noch keine Preise. Preise kommen von selbst aus jedem Preisspiegel eines Projekts, oder hier aus alten Angeboten und Preisspiegeln.',
  local: 'Die Preisdatenbank liegt nur in diesem Browser. Für Sicherung und Team: als Datei sichern und in den Büroordner legen.',
  example: 'Beispiel – erfundene Preise, wird nicht gespeichert.',
  showExample: 'Beispiel ansehen',
  exampleBack: 'zurück zur eigenen Preisdatenbank',
  backUpFile: 'als Datei sichern',
  readFile: 'Datei einlesen',
  clear: 'leeren',
  clearReally: 'wirklich alle Preise löschen? Vorher als Datei sichern.',
  clearYes: 'ja, leeren',
  // Suche
  searchTitle: 'Preise suchen',
  searchLead: 'Jedes Wort muss vorkommen; T30 findet nur T30, nie T90. Preise werden nur innerhalb einer Einheit verglichen.',
  searchText: 'Suchbegriffe, z. B. Innentür T30',
  unit: 'Einheit',
  trade: 'Gewerk',
  allTrades: 'alle Gewerke',
  fromYear: 'ab Jahr',
  onlyCommissioned: 'nur beauftragt',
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
  ingestLead:
    'Ein Angebot (X84) oder Auftrag (X86) eines vergangenen Projekts, oder ein Preisspiegel als Excel/CSV aus der eigenen AVA. Ein LV daneben (GAEB oder Kurztextliste) ergänzt die Texte über die OZ.',
  chooseFile: 'Datei wählen',
  chooseLv: 'LV daneben wählen',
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
  surchargeLead: 'Wer den Auftrag bekam. Ein X86 setzt ihn von selbst; hier lässt er sich setzen oder ändern.',
  noSurcharge: 'kein Zuschlag',
  surchargeProvenance: (x86: boolean, date: string) => `${x86 ? 'aus X86' : 'vom Planer'}, ${date}`,
  // Einstellungen
  synonymsTitle: 'Eigene Synonyme',
  synonymsLead:
    'Eine Gruppe je Zeile, Wörter mit Komma. In den Default-Einstellungen leer: welche Wörter gleich sind, legt der eigene Wortschatz fest – T30 und EI30 sind nicht dieselbe Aussage.',
  indexTitle: 'Preisindex',
  indexLead:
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
  tradeLead:
    'Eine Reihe je Gewerk, wo das Gewerk anders läuft als der Gesamtindex. In den Default-Einstellungen leer: dann gilt der Standard-Index. Mit einer Gewerkereihe steht bei jedem Preis ihr Abstand zum Gesamtindex.',
  tradeRow: (g: string) => `Gewerk ${g}`,
  projectTitle: 'Projekteinstellungen',
  projectLead: 'Gelten nur in diesem Projekt und gehen den eigenen Einstellungen vor: die Bauwerksart (Gesamtindex des Projekts) und eine Reihe je Gewerk des Projekts.',
  buildingType: 'Bauwerksart (Gesamtindex des Projekts)',
  projectTradeRow: (g: string) => `Gewerk ${g} in diesem Projekt`,
  noProject: 'Kein Projekt geöffnet — Projekteinstellungen gibt es nur in einem Projekt.',
  manualTitle: 'Reihe von Hand',
  indexValues: 'Indexwerte (Jahr=Wert je Zeile)',
  // Baustein „In Preisdatenbank übernehmen“
  adoptionTitle: 'In Preisdatenbank übernehmen',
  adoptionLead:
    'Legt jeden Preis dieses Preisspiegels mit Bieter, Angebotsdatum und Vergabe in der eigenen Preisdatenbank ab, wie angeboten und nicht indexiert; indexiert wird beim Lesen. Geschrieben wird nur mit „Übernehmen“.',
  lot: 'Los',
  award: (project: string, lot: string | null, trade: string | null) =>
    `Vergabe: ${project}${lot ? ` · Los ${lot}` : ' · Los nicht angegeben'}${trade ? ` · ${trade}` : ''}`,
  bidDate: (bidder: string) => `Angebotsdatum ${bidder}`,
  ready: (n: number) => `${n} Preis(e) bereit zur Übernahme.`,
  withoutDate: (bidder: string) => `⚠ Angebotsdatum fehlt: ${bidder} — nicht indexierbar, bis es nachgetragen ist.`,
  adopt: 'Übernehmen',
  notRun: 'Noch kein Ergebnis: den Ausgang „Preise“ eines Preisspiegels an diesen Baustein anschließen und neu rechnen.',
  priceLevelMissing: '⚠ Preisstand fehlt — nicht indexiert. Jahr und Quartal angeben:',
  priceLevelYear: 'Jahr der Preise',
  priceLevelQuarter: 'Quartal der Preise',
  priceLevelQuarterUnknown: 'Quartal unbekannt',
  setPriceLevel: 'Preisstand setzen',
  readDestatis: 'Baupreisindex von Destatis einlesen (Flatfile CSV) …',
  destatisLead:
    'Die Tabelle 61261 aus GENESIS-Online selbst herunterladen (Format „Flatfile CSV“) und hier einlesen. Alle Reihen der Datei kommen in die eigenen Einstellungen (Gesamt je Bauwerksart und je Bauleistung), mit Quelle nach der Datenlizenz Deutschland; Quartalswerte, wo vorhanden. Welche gilt, wird oben gewählt.',
  destatisRead: (n: number, m: string[]) => `${n} Indexreihe(n) gelesen.${m.length ? ` ${m.join(' · ')}` : ''}`,
  destatisFilter: 'Reihe suchen',
  destatisFilterExample: 'z. B. Büro Trockenbau einschließlich',
  destatisNo: 'Keine Reihe passt zur Suche.',
  destatisRow: 'Indexreihe',
  adoptDestatis: 'alle Reihen übernehmen, diese als Standard-Index',
  destatisAll: (n: number) => `alle ${n} Reihen übernehmen`,
  indexName: 'Reihenname',
  indexSource: 'Quelle, Basisjahr',
  save: 'übernehmen',
  // Schätzpreise: die Preisdatenbank als Preisbasis
  asBase: 'Preisdatenbank als Preisbasis',
  onlyCommissionedBase: 'nur beauftragte Preise',
  baseLead: (n: number) =>
    `${n} Preise in der Preisdatenbank dieses Browsers. Sie zählen als Kandidaten mit, ohne OZ: eine OZ aus einem anderen Projekt sagt über dieses nichts.`,
};

/** The Abrechnung words, plain German; a layout may pass them through `inLowerCase`. */
export const TEXTS_CONSTRUCTION = {
  title: 'Abrechnung',
  lead: 'Nach der Vergabe: Auftrags-LV, Aufmaß, Nachträge, Rechnungen und Kostenverfolgung dieser Vergabe. Das LV bleibt, wie es ausgeschrieben wurde.',
  // Auftrag
  agreementTitle: 'Auftrags-LV',
  noAgreement: 'Noch kein Auftrags-LV. Aus der Vergabe übernehmen, aus einem Preisspiegel dieses Workflows oder eine X86 laden.',
  fromBidComparison: 'aus dem Preisspiegel übernehmen',
  bidderChoice: 'Auftragnehmer im Preisspiegel',
  loadX86: 'Auftrag (X86) laden',
  contractor: 'Auftragnehmer',
  removeAgreement: 'Auftrags-LV entfernen',
  agreementRow: (on: string, n: number, sum: string, without: number) => `${on} · ${n} Positionen · Auftragssumme ${sum}${without ? ` (${without} ohne Preis oder Menge)` : ''}`,
  // Vergabe: the Auftrag
  contractTitle: 'Auftrag',
  noContract: 'Noch kein Auftrag festgelegt. Den Bieter wählen, der den Auftrag erhält; der Auftrag geht dann an die Abrechnung des Gewerks.',
  contractWithoutMirror: 'Erst den Preisspiegel laufen lassen: Angebote (X84) in den Baustein Preisspiegel laden.',
  contractBidder: 'Bieter, der den Auftrag erhält',
  contractSet: 'als Auftrag festlegen',
  contractBack: 'Auftrag zurücknehmen',
  // Auftragsdatum and a withdrawn Auftrag
  contractDate: 'Auftragsdatum',
  setContractDate: 'Datum übernehmen',
  contractFrom: (date: string) => `Auftrag vom ${date}`,
  withoutContractDate: 'ohne Auftragsdatum',
  undone: (award: string, on: string) =>
    `Die Vergabe „${award}“ hat den Auftrag zurückgenommen. Die Abrechnung rechnet weiter mit dem Auftrags-LV an ${on}, bis es entfernt oder ein neuer Auftrag übernommen wird.`,
  undoneShort: 'Auftrag in der Vergabe zurückgenommen',
  toAcknowledgement: 'zur Kenntnis nehmen',
  contractNext: 'an die Abrechnung weitergegeben; dort wird er übernommen, nie still ersetzt',
  // Incoming from other workflows
  inflowTitle: 'Neu aus anderen Workflows',
  inflowRow: (what: string, from: string, version: number, occasion: string) => `${what} aus „${from}“, Fassung ${version}: ${occasion}`,
  // The way to the Bau workflow
  removeLead: (trade: string) => `Die Abrechnung läuft im Workflow „Abrechnung“ des Gewerks ${trade}: Auftrag, Aufmaß, Nachträge, Rechnungen. Die Kostenverfolgung unten gilt für das ganze Projekt.`,
  toConstruction: 'Workflow Abrechnung öffnen',
  oldState: 'Dieser Workflow hat noch einen Abrechnungsstand. Er zieht beim ersten Öffnen des Workflows Abrechnung dorthin um.',
  noTrade: 'Das Projekt hat noch kein Gewerk; eine Abrechnung gehört zu einem Gewerk.',
  mirrorInExport: 'Der Preisspiegel gehört seit November 2026 in den Workflow Vergabe des Gewerks. Dieser hier läuft weiter, wie er ist.',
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
  assignmentLead: 'Vorgeschlagen aus den Überschriften. Erst übernehmen, wenn jede Spalte stimmt — eine Menge in der falschen Spalte ist eine falsche Rechnung.',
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
  costsLead: 'Alle Vergaben des Projekts: Budget → Auftrag → Nachträge → Prognose → abgerechnet. Leer heißt: keine Angabe.',
  // Leistungsstand aus Bauablauf-Studio (bauablauf-kosten/1)
  serviceTitle: 'Leistungsstand aus Bauablauf-Studio',
  // Dezent, ohne Datum, fällt mit der nächsten 0.1.x weg.
  constructionSequenceHint: 'Liest Dateien aus Bauablauf-Studio (learnbymaking.com/bauablauf)',
  serviceLead:
    'Wie weit die Arbeit je Position ist, aus dem Modell und den gemeldeten Ist-Werten. Steht neben dem LV: keine LV-Menge und kein Aufmaß; abgerechnet wird nach Aufmaß.',
  readService: 'Leistungsmeldung lesen (JSON) …',
  serviceNoJson: (file: string) => `${file}: keine JSON-Datei.`,
  serviceNotFound: (file: string) => `${file}: keine Leistungsmeldung (bauablauf-kosten/1).`,
  serviceNo: 'Noch keine Leistungsmeldung. Den Plan aus Bauablauf-Studio im Terminplan lesen oder hier die Datei wählen.',
  serviceWithoutAgreement: 'Erst das Auftrags-LV festlegen: die Meldung wird über Los und OZ dem Auftrag zugeordnet.',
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
  create: TEXTS_CREATE,
  overview: TEXTS_OVERVIEW,
  node: TEXTS_NODE,
  projectGraph: TEXTS_PROJECT_GRAPH,
  window: TEXTS_WINDOW,
  transitMap: TEXTS_TRANSIT_MAP,
  results: TEXTS_RESULTS,
  refresh: TEXTS_REFRESH,
  estimates: TEXTS_ESTIMATES,
  workflowTabs: TEXTS_WORKFLOW_TABS,
  properties: TEXTS_PROPERTIES,
  post: TEXTS_POST,
  projectPages: TEXTS_PROJECT_PAGES,
  items: TEXTS_ITEMS,
  trackPages: TEXTS_TRACK_PAGES,
  formSheets: TEXTS_FORM_SHEETS,
  assignment: TEXTS_ASSIGNMENT,
  level: TEXTS_LEVEL,
  phases: TEXTS_PHASES,
  lvTable: TEXTS_LV_TABLE,
  positionView: TEXTS_POSITION_VIEW,
  planviewer: TEXTS_PLANVIEWER,
  assumptions: TEXTS_ASSUMPTIONS,
  palette: TEXTS_PALETTE,
  ownSettings: TEXTS_OWN_SETTINGS,
  stationGroups: TEXTS_STATION_GROUPS,
  bidComparison: {
    title: 'Preisspiegel',
    lead: 'Mehrere Angebote (X84) nebeneinander, mit Schätzpreis, Min · Median · Max und Abweichung je Bieter. Nichts wird ins LV geschrieben.',
    bidder: 'Name des Bieters',
    chooseBid: 'Angebot wählen (X84)',
    loaded: (file) => `${file} geladen`,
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
    cashDiscountHint: 'Die Rangfolge vergleicht die Wertungssumme nach Nachlass. Skonto steht nur daneben und ist nicht eingerechnet.',
    discountTitle: 'Nachlass und Skonto je Angebot (von Hand)',
    discountColumn: { prozent: 'Nachlass %', betrag: 'Nachlass €', skontoProzent: 'Skonto %', skontoTage: 'Skonto Tage' },
    discountField: (field, bidder) => `${{ prozent: 'Nachlass %', betrag: 'Nachlass €', skontoProzent: 'Skonto %', skontoTage: 'Skonto Tage' }[field]} ${bidder}`,
    missingPrice: (bidder, n) => `⚠ ${bidder}: ${n} Preis${n === 1 ? '' : 'e'} fehlt — Angebot unvollständig, nicht gereiht`,
    ofWhichAssignment: (n) => ` (davon ${n} mit Zuordnung zu prüfen)`,
    substituteQuestion: 'Rangprüfung mit Ersatzpreisen …',
    substituteLead:
      'Nur zur Prüfung, ob sich die Bieterreihenfolge ändert. Die Ersatzpreise ändern kein Angebot, werden nicht gespeichert und gehen in keine Ausgabe. Sollen fehlende Preise dafür ersetzt werden?',
    substituteRule: 'Ersatzpreis',
    substituteRules: { hoechster: 'höchster Preis im Bieterfeld', mittel: 'Mittelwert der anderen Bieter', hand: 'von Hand' },
    substituteInsert: 'Ja, Ersatzpreise einsetzen und Reihung prüfen',
    discardSubstitute: 'Ersatzpreise verwerfen',
    substituteTitle: 'Reihung mit Ersatzpreisen (nur Prüfung)',
    substitutePriceOf: (oz, bidder) => `Ersatzpreis ${oz} ${bidder}`,
    substituteRow: (oz, shortText, bidder, price) => `⚠ Ersatzpreis ${oz} ${shortText}, ${bidder}: ${price}`,
    substituteNo: (oz, bidder) => `⚠ ${oz}, ${bidder}: kein Ersatzpreis (kein anderer Bieter hat einen Preis, nichts eingetragen) — bleibt ungereiht`,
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
    referenceBandLead: 'Ein EP außerhalb gilt als auffällig gegenüber der Schätzung. Leer: nicht angewendet.',
    referenceBandEmpty: 'leer — nicht angewendet',
    confirmed: 'bestätigt',
    preset: 'Vorgabe',
    referenceOn: 'Preise aus der Preisdatenbank vergleichen',
    referenceLead: 'Je Position der Median früherer Preise des Büros mit gleicher Einheit und ähnlichem Text — wie bei den Schätzpreisen.',
    sinceYear: 'nur Preise ab Jahr',
    index: (year) => `ältere Preise auf ${year} indexieren`,
    indexState: (state) => `${state} (Werkzeug Preisdatenbank)`,
    loadBudget: 'Budget laden (GAEB oder Tabelle mit OZ und EP)',
    removeBudget: 'Budget entfernen',
    budgetLead: 'Das Budget ist kein Angebot: es steht neben den Preisen und geht nie in die Preisdatenbank.',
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
    inDatabaseLead:
      'Nach jedem Lauf gehen die Preise dieser Angebote mit Projekt, Gewerk und Bieter in die Preisdatenbank des Büros; dieselbe Datei zählt nur einmal.',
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
