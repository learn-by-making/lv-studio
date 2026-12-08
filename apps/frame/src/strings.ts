/**
 * The words of the layout "frame". German, impersonal. The shared parts take
 * their own words from `TEXTS` in `@lv-studio/gemeinsam`; these are the frame's: the window buttons,
 * the dock's title line, the tabs, the LV grid, the status line, the top bar's menu and buttons, the
 * start without a project.
 */
import type { StationGroupWords } from '@lv-studio/gemeinsam/app';
import type {
  DockRepair,
  DockWords,
  DockZone,
  NoticesWords,
  ProjectBrowserWords,
  ProjectsWords,
  StatusLineWords,
  TabStripWords,
  TopTabsWords,
  WorkflowPropertiesWords,
  BlockTabsWords,
} from '@lv-studio/gemeinsam/dock';
import type { LvGridWords, LvOutlineWords } from '@lv-studio/gemeinsam/lv';
import type { LoadedStandsWords } from '@lv-studio/gemeinsam/pages';

const ZONE: Record<DockZone, string> = { left: 'links', right: 'rechts', top: 'oben', bottom: 'unten' };

/** A window by its name on screen, else by its id. */
const windowName = (id: string): string => (T.windows as Record<string, string>)[id] ?? id;

function repaired(list: readonly DockRepair[]): string {
  const said = new Set<string>();
  for (const r of list) {
    if (r.kind === 'unreadable') said.add('sie war nicht lesbar, die Fenster stehen wieder am Anfang');
    else if (r.kind === 'unknown-window') said.add(`das Fenster „${windowName(r.window)}“ gibt es nicht mehr`);
    else if (r.kind === 'missing-window') said.add(`das Fenster „${windowName(r.window)}“ fehlte und steht an seinem Anfangsplatz`);
    else if (r.kind === 'zone-size') said.add(`der Bereich ${ZONE[r.zone]} ist schmaler, damit die Mitte Platz behält`);
    else if (r.kind === 'float-rect') said.add(`das Fenster „${windowName(r.window)}“ ist wieder ganz auf dem Bildschirm`);
    else if (r.kind === 'zone-list') said.add(`die Reihenfolge ${ZONE[r.zone]} ist neu gelesen`);
    else if (r.kind === 'place-not-allowed') said.add(`das Fenster „${windowName(r.window)}“ steht wieder an seinem Anfangsplatz`);
  }
  return `Die gemerkte Fensteranordnung passte nicht mehr zu diesem Bildschirm: ${[...said].join('; ')}.`;
}

export const DOCK_WORDS: DockWords = {
  windows: 'Fenster',
  toggle: (title, open) => (open ? `${title} ausblenden` : `${title} einblenden`),
  // The signs here are the text fallback; the frame draws its line signs (`layout.tsx`, `FRAME_DOCK_WORDS`).
  to: {
    top: { label: 'andocken oben', sign: '⬒' },
    left: { label: 'andocken links', sign: '◧' },
    bottom: { label: 'andocken unten', sign: '⬓' },
    right: { label: 'andocken rechts', sign: '◨' },
    float: { label: 'schwebend', sign: '❐' },
  },
  large: { label: 'Vollbild: über die ganze Mitte', sign: '⤢' },
  unlarge: { label: 'Vollbild verlassen (Esc)', sign: '⤡' },
  lock: { off: 'Andocken sperren: das nächste Fenster dieser Seite stapelt sich darunter', on: 'Andocken gesperrt: lösen', sign: '⊡' },
  middleFull: { off: 'Vollbild: die Mitte über den ganzen Arbeitsbereich', on: 'Vollbild verlassen (Esc)', signOff: '⤢', signOn: '⤡' },
  closePanel: 'ausblenden (Esc)',
  grip: (zone) => `Rand ${ZONE[zone]} verschieben; Doppelklick setzt die Breite zurück`,
  split: 'Grenze zwischen zwei Fenstern verschieben; Doppelklick teilt gleich auf',
  fold: { open: (title) => `${title} aufklappen`, close: (title) => `${title} zuklappen` },
  landing: { left: 'links andocken', right: 'rechts andocken', top: 'oben andocken', bottom: 'unten andocken' },
  fullscreen: {
    label: 'Vollbild',
    on: 'Vollbild: Adressleiste und Browserrand ausblenden (zurück mit Esc oder F11)',
    off: 'Vollbild beenden (Esc)',
    signOn: 'Vollbild',
    signOff: 'Vollbild beenden',
    unavailable: 'Vollbild: dieser Browser erlaubt es hier nicht (F11 geht oft trotzdem)',
  },
  repaired,
};

/**
 * The window „Stationen“. Words on screen: the track is the Workflow, a Workflow node a
 * Station, a block inside a Baustein, a Gewerk an LV.
 */
export const TAB_WORDS: TabStripWords = {
  workflows: 'Stationen',
  stations: 'Bausteine der Station',
  noWorkflows: 'Kein LV geöffnet',
  noStations: 'Diese Station hat noch keine Bausteine.',
  workflowWithoutStations: 'Dieser Workflow hat keine Stationen.',
  categories: 'Bausteine nach Bausteinart',
  dataKinds: 'Bausteine nach Datenart',
  noFamily: 'ohne Datenart',
  noneInGroup: { sign: '–', name: 'kein Baustein' },
};

/**
 * The four station groups in the frame: English, lower case.
 * Deliberately English, an agreed exception to the German UI; do not translate.
 */
export const STATION_GROUP_WORDS: StationGroupWords = { eingang: 'input', uebersetzt: 'data', arbeit: 'work', ausgabe: 'output', ohne: 'ohne Gruppe' };

/** The words of the shared LV grid (`LvGridWords`): plain impersonal German, most of them Stapel's. */
const LV_GRID: LvGridWords = {
  // „Tabelle | Baum“ as two buttons, the long text a column to switch on.
  views: {
    group: 'Ansicht',
    names: { tabelle: 'Tabelle', baum: 'Baum' },
    tips: {
      tabelle: 'Das LV als Tabelle',
      baum: 'Das LV als Baum: Titel zum Aufklappen, Menge, EP, GP; ein Doppelklick öffnet die Position',
    },
    longColumn: { label: 'Langtext', tip: 'Spalte Langtext zeigen oder ausblenden' },
    allLong: { open: 'Langtexte auf', close: 'Langtexte zu', tip: 'Alle Langtexte aufklappen, oder wieder auf eine Zeile' },
  },
  // The Eingabemodus (screen half): value, Enter, next row; a typed 0 is no value.
  typing: {
    button: 'Eingabemodus',
    tip: 'Menge oder EP Zeile für Zeile eintippen: Wert, Enter, nächste Zeile',
    columns: { menge: 'Menge', ep: 'EP' },
    scopes: { fehlt: 'nur fehlende', alle: 'alle Positionen' },
    reason: 'Grund / Quelle',
    start: 'Beginnen',
    cancel: 'Abbrechen',
    running: (column, left, reason) => `Eingabemodus ${column} · noch ${left} · Grund / Quelle: ${reason || 'ohne Angabe'}`,
    end: 'Beenden',
    input: (column, oz) => `${column} ${oz}`,
  },
  // „Tabula rasa“: one question, then one undo step.
  gone: {
    button: (n) => `${n} entfallene entfernen`,
    question: (n) => `${n === 1 ? '1 entfallene Position' : `${n} entfallene Positionen`} entfernen?`,
    yes: 'Entfernen',
    no: 'Abbrechen',
  },
  // Baum: a double-click opens the position, where it is edited.
  window: { title: (oz) => `Position ${oz}`, reason: 'Grund / Quelle', save: 'Übernehmen', close: 'Schließen' },
  // Titel and Untertitel from the grid, the icon „Gliederung“.
  outline: {
    button: 'Gliederung',
    tip: 'Gliederung: Titel, OZ-Maske und neu nummerieren',
    panel: 'Gliederung und Nummerierung',
    close: 'Schließen',
    group: 'Titel einfügen',
    menu: 'Titel einfügen',
    insert: { before: 'Titel davor', after: 'Titel danach', sub: 'Untertitel' },
    tips: {
      before: 'Einen Titel vor dem Titel der Cursorzeile einfügen',
      after: 'Einen Titel nach dem Titel der Cursorzeile einfügen',
      sub: 'Einen Untertitel einfügen; enthält der Titel Positionen, wandern sie ab der Cursorzeile darunter',
    },
    noTitle: 'Keine Zeile gewählt: erst eine Position anklicken.',
    preview: {
      head: 'Vorschau',
      ozNew: 'OZ neu',
      changed: (oz) => `→ ${oz}`,
      fresh: 'neu',
      summary: (titles, positions) =>
        [
          titles > 0 ? `${titles === 1 ? '1 Titel bekommt' : `${titles} Titel bekommen`} eine neue OZ` : '',
          positions > 0 ? `${positions === 1 ? '1 Position bekommt' : `${positions} Positionen bekommen`} eine neue OZ` : '',
        ]
          .filter(Boolean)
          .join(', '),
      mask: 'die OZ-Maske bekommt eine Untertitel-Ebene',
      take: 'übernehmen',
      drop: 'verwerfen',
      dropped: 'Verworfen: LV und OZ-Maske bleiben, wie sie waren.',
    },
  },
  // Baum as in AVA programs: the LV row on top, a sign per Positionsart (as in Klassisch).
  tree: {
    lvRow: 'LV',
    net: 'Netto',
    vat: (rate) => `MwSt ${String(rate).replace('.', ',')} %`,
    gross: 'Brutto',
    kindSigns: { bedarf: 'B', wahl: 'W', zulage: 'Z', ausfuehrungsbeschreibung: 'A', text: 'T', dokument: 'D' },
    kindNames: {
      normal: 'Normalposition',
      bedarf: 'Bedarfsposition',
      wahl: 'Wahlposition',
      zulage: 'Zulageposition',
      ausfuehrungsbeschreibung: 'Ausführungsbeschreibung',
      text: 'Hinweistext',
      dokument: 'Dokument',
    },
  },
  table: 'Leistungsverzeichnis',
  cols: {
    oz: 'OZ',
    art: 'Art',
    short: 'Kurztext',
    long: 'Langtext',
    qty: 'Menge',
    // „ME“ as in the design's table, so the column is as narrow as its values; the full name below.
    unit: 'ME',
    ep: 'EP',
    gp: 'GP',
    kg: 'KG',
    sync: 'Sync',
    src: 'Herkunft',
    status: 'Status',
  },
  colNames: { unit: 'Mengeneinheit' },
  // A missing value is the en dash, bold and red (frame.css); its name stays „fehlt“.
  missing: '–',
  missingName: 'fehlt',
  checkMarks: { label: 'Prüfmarken', tip: 'Fehlende Werte und Prüfmarken hervorheben' },
  // Prüfmarken set by hand: „!“ bold in the one red, named „Prüfmarke“ and its note.
  marks: {
    sign: '!',
    name: (notes) => (notes.length === 0 ? 'Prüfmarke' : `Prüfmarke: ${notes.join('; ')}`),
    head: 'Prüfmarken',
    none: 'Keine Prüfmarke an dieser Position.',
    places: { position: 'Position', quantity: 'Menge', unitPrice: 'EP', shortText: 'Kurztext', longText: 'Langtext', unit: 'Einheit' },
    set: (place) => `Prüfmarke setzen: ${place}`,
    newNote: 'Notiz zur neuen Prüfmarke (nach Wunsch)',
    note: 'Notiz',
    setAt: (when) => `gesetzt ${when}`,
    doneAt: (when) => `erledigt ${when}`,
    open: 'offen',
    done: 'erledigt',
    reopen: 'wieder offen',
    remove: 'entfernen',
    toItem: 'als offenen Punkt aufnehmen',
    inItems: 'als offener Punkt aufgenommen',
    itemTopic: (place, note) => note ?? `Prüfmarke: ${place} prüfen`,
    itemAdded: (oz) => `Offener Punkt aufgenommen: ${oz}`,
    already: (place) => `${place}: hier steht schon eine offene Prüfmarke. Die Notiz steht in „Eigenschaften“.`,
  },
  noQuantity: 'Diese Positionsart hat keine Menge und keinen Preis.',
  withoutGp: 'ohne GP',
  notInSum: 'nicht in der Summe',
  edited: 'von Hand geändert',
  conflict: 'Konflikt',
  manual: 'von Hand',
  newShort: 'Neue Position',
  preamble: 'Vorbemerkung',
  fromRooms: (n, one, many) => `aus ${n} ${n === 1 ? one : many}`,
  subject: { raum: 'Raum', tuer: 'Tür', einbau: 'Einbau', bauteil: 'Bauteil' },
  subjects: { raum: 'Räumen', tuer: 'Türen', einbau: 'Einbauten', bauteil: 'Bauteilen' },
  skipped: (n) => `${n} übersprungen`,
  status: { konflikt: 'Konflikt', manuell: 'von Hand', geaendert: 'geändert', neu: 'neu' },
  titleCount: (n) => `${n} Position${n === 1 ? '' : 'en'}`,
  expand: (title) => `${title} aufklappen`,
  collapse: (title) => `${title} zuklappen`,
  sum: 'Summe netto',
  noPrices: 'noch keine Preise',
  unlockAsk: (n) => `berechnet aus ${n} ${n === 1 ? 'Zeile' : 'Zeilen'}. Enter: von Hand überschreiben, Esc: lassen`,
  reasonLabel: 'Grund / Quelle',
  reasonHint: 'Nach Wunsch. Enter übernimmt, Esc bricht ab.',
  moreColumns: (n) => `+ ${n} ${n === 1 ? 'Spalte' : 'Spalten'}`,
  hiddenColumns: (names) => `Ausgeblendet: ${names}`,
  hiddenHead: 'Ausgeblendet, die Breite reicht nicht',
  hiddenNote: 'Eine gezeigte Spalte macht die Tabelle breiter als das Fenster; sie scrollt dann waagrecht.',
  showColumn: 'zeigen',
  hideColumn: (name) => `Spalte ${name} wieder ausblenden`,
  resize: (name) => `Breite der Spalte ${name}: ziehen, Doppelklick setzt zurück`,
  grip: 'Zeile verschieben: am Griff ziehen (Alt kopiert), oder Alt + Pfeil nach oben oder unten',
  noLv: 'Noch kein LV.',
  noHit: '0 Treffer',
  partial: 'Offene Bausteine',
  // The keys are the table's tooltip, not a line under it (no explaining text on the surface).
  keys: 'Pfeiltasten bewegen · Enter bearbeitet · Esc bricht ab · Tab nächste Zelle · Entf löscht · + neue Position · ! Prüfmarke · Strg+X/C/V/D · am Griff ziehen verschiebt, Alt kopiert',
  propertyTabs: {
    group: 'Eigenschaften der Position',
    position: 'Position',
    quantity: 'Menge',
    price: 'Preis',
    text: 'Text',
    table: {
      kind: 'Eigenschaften der Tabelle',
      type: 'Tabelle',
      head: 'Die ganze Tabelle: Gliederung, Spalten und Darstellung (Klick in die Kopfzeile)',
      outline: 'Gliederung',
      columns: 'Spalten',
      display: 'Darstellung',
      columnsLead: 'Spalten zeigen oder ausblenden (OZ, Kurztext, Menge, ME, EP und GP bleiben immer):',
    },
  },
  sumOf: (lv: string) => `Summe LV ${lv}`,
  head: {
    fold: (next: number, depth: number) => (next === 0 ? 'Nur die Titel zeigen' : next === depth ? 'Alles aufklappen' : `Aufklappen bis Ebene ${next}`),
    filter: 'Filter',
    search: 'Suchen (Strg+F)',
    plus: 'Einfügen: Titel, Untertitel, Spalte',
    column: 'Spalte …',
  },
  folds: {
    group: 'Titelansicht',
    names: { titel: 'Nur die Titel', einzeln: 'Titel einzeln öffnen', offen: 'Ganzes LV offen' },
    tips: {
      titel: 'Nur die Titel: alle Titel zu, ein Klick auf einen Titel öffnet ihn',
      einzeln: 'Titel einzeln: ein Titel ist offen, ein Klick auf einen anderen öffnet ihn und schließt den ersten',
      offen: 'Ganzes LV: alle Titel offen',
    },
  },
  // Row height and text size of the table: its properties, tab „Darstellung“, in named steps.
  size: {
    row: 'Zeilenhöhe',
    text: 'Schriftgröße',
    rowSteps: { kompakt: 'kompakt', normal: 'normal', weit: 'weit' },
    textSteps: { klein: 'klein', normal: 'normal', gross: 'groß' },
  },
  commands: {
    noCount: 'Keine Zahl. Unverändert.',
    justificationMissing: 'Ohne Grund wird kein berechneter Wert überschrieben.',
    // „Grund / Quelle“ may stay empty: no reason is made up, the log says „ohne Angabe“.
    quantityReason: '',
    priceReason: '',
    textReason: 'Text im Blatt bearbeitet',
    newTitle: 'Neuer Titel',
    copied: (n, cut) => `${n} ${n === 1 ? 'Position' : 'Positionen'} ${cut ? 'ausgeschnitten' : 'kopiert'}`,
  },
  parts: {
    values: 'Werte',
    oz: 'OZ',
    kind: 'Positionsart',
    unit: 'Einheit',
    quantity: 'Menge',
    unitPrice: 'EP',
    totalPrice: 'GP',
    breakdown: 'Rechenweg',
    noFormula: 'Von Hand angelegt, keine Rechnung dahinter.',
    lumpSum: 'Pauschal: die Menge ist 1, die Zeilen sagen, was sie abdeckt.',
    componentId: 'Bauteil-ID',
    section: 'Bauabschnitt',
    deduction: 'Abzug',
    more: (n) => `alle ${n} Zeilen zeigen`,
    less: 'weniger zeigen',
    skipped: 'Übersprungen:',
    // The sentence under „Übersprungen“ goes (no repeated sentence about a missing value).
    skippedNote: '',
    manualHead: 'Werte von Hand',
    fields: { shortText: 'Kurztext', longText: 'Langtext', quantity: 'Menge' },
    original: 'Original',
    reason: 'Grund / Quelle',
    noReason: 'ohne Angabe',
    when: 'gesetzt',
    reset: 'auf Quellwert zurücksetzen',
    historyHead: 'Verlauf',
    noHistory: 'Noch keine Änderung und kein Eintrag im Protokoll für diese Position.',
    conflictHead: (field) => `Konflikt: ${field}`,
    conflictLead: 'Die Quelle hat sich geändert, der Wert war von Hand gesetzt. Hier wird entschieden.',
    fromSource: 'Quelle',
    fromManual: 'von Hand',
    takeSource: 'Quelle übernehmen',
    keepManual: 'von Hand behalten',
    kindConflictHead: 'Konflikt: Positionsart',
    kindConflictText: (source, manual) => `Die Quelle sagt jetzt „${source}“, von Hand steht „${manual}“.`,
    kindSource: (word) => `„${word}“ aus der Quelle übernehmen`,
    kindManual: (word) => `„${word}“ behalten`,
    priceHead: 'Einheitspreis',
    priceConflict: 'Konflikt beim EP',
    sourceHead: 'Quelle',
    newFromSource: 'neu aus der Quelle',
    noPosition: 'Diese Position gibt es im offenen LV nicht (mehr).',
    textHead: 'Text',
  },
};

/** The status line under the work area. */
export const STATUS_WORDS: StatusLineWords = {
  line: 'Statuszeile',
  path: 'Ort im Projekt',
  separator: '/',
  stand: (file) => `Stand: ${file}`,
  // The VE is the Gewerk (the LV), then the phase of the open Workflow; a project-wide one says „projektweit“.
  place: { ve: (name) => `VE ${name}`, lp: (phase) => phase, wide: 'projektweit' },
  more: 'mehr',
  moreTip: 'Ort, Zustand, Offenes und die letzte Meldung zeigen',
};

/** How many, before a kind's word; nothing where the source does not count. */
const many = (n: number | undefined, one: string, more: string) => (n === undefined ? more : `${n} ${n === 1 ? one : more}`);

/** „Hinweise“ in the top bar: the button, its list, the word for each kind of notice. */
export const NOTICES_WORDS: NoticesWords = {
  button: 'Hinweise',
  count: (n) => `${n} ${n === 1 ? 'Hinweis' : 'Hinweise'}`,
  sign: '!',
  // The narrow top bar: the count alone after the sign; without notices the sign alone.
  short: (n) => (n === 0 ? '!' : String(n)),
  tip: (n) => (n === 0 ? 'Keine Hinweise zum offenen Workflow' : `${n} ${n === 1 ? 'Hinweis' : 'Hinweise'} zum offenen Workflow zeigen`),
  none: 'Keine Hinweise.',
  // Each notice names its task.
  kind: {
    nichtGelaufen: () => 'Fehler beheben',
    konflikt: (n) => `${many(n, 'Konflikt', 'Konflikte')} entscheiden`,
    regeln: (n) => `${many(n, 'Regel', 'Regeln')} bestätigen`,
    pruefen: (n) => `${many(n, 'Meldung', 'Meldungen')} klären`,
    befunde: (n) => `${many(n, 'Befund', 'Befunde')} prüfen`,
    checkpoint: () => 'Prüfpunkt bestätigen',
    pruefmarken: (n) => `${many(n, 'Prüfmarke', 'Prüfmarken')} erledigen`,
    nichtAktuell: (n) => `↻ ${many(n, 'Baustein', 'Bausteine')} aktualisieren`,
    ordner: () => 'Projektordner abgleichen',
  },
  more: (n) => `(und ${n} weitere)`,
  open: 'Dorthin wechseln',
  // Missing values are no notices: one section, not counted at the button.
  missingHead: 'Fehlende Werte',
  missing: {
    mengen: (n) => `${n} ${n === 1 ? 'Menge' : 'Mengen'}`,
    preise: (n) => `${n} ${n === 1 ? 'Einheitspreis' : 'Einheitspreise'}`,
    vorlagen: (n) => `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} ohne Positionsvorlage`,
    sonstige: (n) => `${n} weitere`,
  },
  // Work in the other Workflows, one line each; never mixed into the open Workflow's list.
  others: {
    head: 'Andere Workflows',
    line: (n, w) => `${n} in ${w}`,
    tip: (n, w) => `${w}: ${n} ${n === 1 ? 'Station braucht' : 'Stationen brauchen'} Arbeit. Dorthin wechseln`,
  },
};

/** „Eigenschaften“ while nothing is selected: the open Workflow itself. */
/** A Baustein in „Eigenschaften“: the type line, the four tabs and their fields. */
export const BLOCK_TABS_WORDS: BlockTabsWords = {
  type: 'Baustein',
  tabs: { baustein: 'Baustein', zustand: 'Zustand', eingaenge: 'Eingänge', ausgang: 'Ausgang' },
  tabsLabel: 'Eigenschaften des Bausteins',
  block: 'Baustein',
  kind: 'Art',
  kinds: { eingang: 'Eingang', uebersetzt: 'übersetzt', arbeit: 'Arbeitsbaustein', ausgabe: 'Ausgabe' },
  chain: 'Teil des Workflows',
  family: 'Familie',
  outline: 'Gliederung der Tabelle',
  outlineLink: 'in den Eigenschaften der Tabelle …',
  state: 'Zustand',
  results: 'Ergebnisse',
  marks: 'Status',
  handEditedName: 'Von Hand bearbeitet',
  handEdited: (n) => (n === 1 ? '1 Wert' : `${n.toLocaleString('de-DE')} Werte`),
  refresh: 'Nicht aktuell',
  changed: 'Seit dem Lauf geändert',
  yes: 'ja',
  no: 'nein',
  missing: 'nicht bekannt',
  notWired: 'nicht verbunden',
  noInputs: 'Dieser Baustein hat keine Eingänge.',
  noOutputs: 'Dieser Baustein hat keinen Ausgang.',
  free: 'frei',
  files: 'Datei',
  noFiles: 'Im letzten Lauf keine Ergebnisdateien.',
  notReachable: 'Die Einstellungen dieses Bausteins lassen sich hier nicht ändern: er liegt nicht in dem Workflow, der gerade offen ist. Über „Zur Station“ stehen sie hier.',
  toStation: 'Zur Station',
  unknown: 'Dieser Baustein ist im offenen Workflow nicht zu finden.',
};

export const WORKFLOW_PROPERTIES_WORDS: WorkflowPropertiesWords = {
  type: 'Workflow',
  kind: 'Art',
  lv: 'LV',
  projectWide: 'ganzes Projekt',
  stations: 'Stationen',
  station: 'Station',
  hint: 'Eine Station, einen Baustein oder eine Zeile im LV anklicken: hier stehen dann ihre Eigenschaften.',
  none: 'Kein Workflow geöffnet.',
  phase: 'Phase',
  locked: 'Phase gesperrt: entsperren',
  open: 'Phase nicht gesperrt: sperren',
};

/** The Ablage (KA3): every file loaded at IN, per LV. */
export const LOADED_STANDS_WORDS: LoadedStandsWords = {
  title: 'Ablage',
  none: 'Noch nichts geladen',
  kind: {
    raumliste: 'Raumliste',
    tuerliste: 'Türliste',
    einbauten: 'Einbauten',
    liste: 'Liste',
    mengenfaecher: 'Bauteilliste',
    ifc: 'IFC-Modell',
    bausteindatei: 'Datei',
  },
  noFileName: 'ohne Dateinamen',
  inBlock: (block) => `im Baustein „${block}“`,
  loaded: (iso) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? `geladen am ${d.toLocaleDateString('de-DE')}` : 'Ladezeit nicht vermerkt';
  },
};

/** The Workflow tabs of the top bar: one per Workflow of the open LV and of the project. */
export const TOP_TABS_WORDS: TopTabsWords = {
  row: 'Workflows',
  more: { sign: (n) => `${n} »`, name: (n) => `${n} weitere ${n === 1 ? 'Workflow' : 'Workflows'}` },
  work: { sign: '•', name: 'braucht Arbeit' },
};

export const T = {
  app: 'LV-Studio',
  /** The occasion a recalculation names in the log. */
  occasion: 'Rahmen',
  windows: {
    workflow: 'Workflow',
    stationen: 'Stationen',
    fahrplan: 'Fahrplan',
    baukasten: 'Baukasten',
    eigenschaften: 'Eigenschaften',
    verlauf: 'Verlauf',
    gliederung: 'Gliederung',
    projekte: 'Projekte',
    projekt: 'Projekt',
    projektBrowser: 'Projekt-Browser',
    dateien: 'Dateien',
    offenePunkte: 'Offene Punkte',
  },
  /**
   * The middle's head: a fixed word for the kind of view, the same for every VE and Workflow, never
   * the name of a project, VE, Workflow, LV or folder (a page says its own kind, from its title).
   * „Eigenschaften“ says only its word too: a position's OZ stands in the window's first line.
   */
  head: {
    lv: 'LV-Ansicht',
    kit: 'Baukasten',
    block: 'Baustein',
    workflow: 'Workflow',
    files: 'Dateien',
    pdfTool: 'PDF-Werkzeug',
    converter: 'Wandler',
    /** The middle while no project is open: the start page. */
    start: 'Startseite',
  },
  /** The window „Einstellungen“: the program's settings, for every project, in groups. */
  settings: {
    title: 'Einstellungen',
    display: 'Darstellung',
    skin: 'Skin',
    /** The skins' names as shown: working names, no product's name. */
    skins: { standard: 'Standard', 'system-os': 'System OS', 'system-ms': 'System MS', architekt: 'Architekt' },
    skinEvening: 'Nur System MS hat keine dunkle Ansicht: es bleibt bei „Dunkel“ hell, im dunklen Rahmen.',
    density: 'Dichte',
    densities: { kompakt: 'Kompakt', komfort: 'Komfort' },
    /** The switch for the explanation line and the note at the foot of „Baustein einfügen“. */
    createExplanation: 'Erklärungen im Fenster „Baustein einfügen“',
    onOff: { an: 'an', aus: 'aus' },
    layout: 'Layout',
    leftWindows: 'Fenster links',
    leftDocked: 'neben der Mitte',
    leftOverlay: 'über der Mitte',
    reset: 'Layout zurücksetzen',
    resetDone: 'Die Fenster stehen wieder an ihrem Anfangsplatz.',
    /** KA2.7: the page „Eigene Einstellungen“ (Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank). */
    ownSettings: 'Eigene Einstellungen',
    ownSettingsOpen: 'Eigene Einstellungen öffnen',
    ownSettingsLead: 'Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben und Preisdatenbank: für alle Projekte des Büros, keine Bausteine. Sie öffnen sich in der Mitte, wenn ein Projekt offen ist.',
    own: 'Benutzerdefiniert',
    logo: 'Logo',
    logoStandard: 'Standard (learnbymaking)',
    logoLoad: 'Eigenes Logo laden …',
    logoLoadTip: 'PNG, JPEG, WebP oder SVG bis 200 KB; es steht unten in der linken Leiste und bleibt in diesem Browser.',
    logoReset: 'Standard-Logo',
    logoText: 'Text daneben',
    logoTextHint: 'nur bei ausgeklappter Leiste zu sehen',
    keys: 'Tastenkürzel',
    keyList: [
      ['Strg+K', 'Suche und Befehle'],
      ['Strg+F', 'in der Tabelle suchen'],
      ['Strg+Z / Strg+Y', 'Rückgängig / Wiederholen'],
      ['!', 'Prüfmarke an der Zelle'],
      ['Esc', 'Vollbild verlassen, Liste schließen'],
    ] as const,
  },
  /**
   * „Eigenschaften“ of the project and of a VE (a click on its line in the Projekt-Browser), and the
   * Workflow's way to the table's Gliederung.
   */
  properties: {
    project: 'Projekt',
    phases: 'Phasen des Projekts',
    noProject: 'Kein Projekt geöffnet.',
    ve: 'Vergabeeinheit',
    veName: 'Name',
    veCostGroup: 'Kostengruppe',
    veGone: 'Diese VE gibt es im Projekt nicht mehr.',
    veMore: 'Weitere Einstellungen der VE gibt es noch nicht.',
    tableOutline: 'Gliederung der Tabelle',
    tableOutlineLink: 'in den Eigenschaften der Tabelle …',
  },
  /** The logo at the foot of the left rail: the placeholder's word, and what is said about an own logo. */
  logo: {
    word: 'learnbymaking',
    placeholder: 'Logo (Platzhalter)',
    own: 'Eigenes Logo',
    wrongType: (name: string) => `„${name}“ ist kein Logo, das LV-Studio zeigen kann: PNG, JPEG, WebP oder SVG.`,
    tooLarge: (name: string, kb: number, max: number) => `„${name}“ ist ${kb} KB groß; ein Logo darf höchstens ${max} KB haben, damit dieser Browser es behalten kann.`,
    unreadable: (name: string) => `„${name}“ ließ sich nicht lesen.`,
    notKept: 'Dieser Browser behält das Logo nicht: es steht nur bis zum nächsten Öffnen da.',
    loaded: (name: string) => `Logo „${name}“ geladen.`,
    reset: 'Das Standard-Logo steht wieder unten links.',
  },
  /** The status line's density at its right end. */
  densityWord: (name: string) => `Dichte: ${name}`,
  /** The two tabs of the window „Dateien“. */
  /** „+ VE“ under the Projekt-Browser. */
  browser: { newName: 'Name der neuen VE', create: 'anlegen', created: (name: string) => `VE „${name}“ angelegt.` },
  /** „Baukasten“ in the top bar: it switches the middle. */
  kit: {
    toKit: 'Baukasten in der Mitte zeigen',
    toWork: 'zurück zur Arbeit (Tabelle oder Seite)',
    /** The Baukasten in the middle while no project is open: what it would show, and the way back. */
    noProject: 'Der Baukasten zeigt die Workflows eines Projekts. Dafür muss erst ein Projekt offen sein: ein Projekt öffnen, ein neues anlegen oder ein Beispiel laden.',
    toStart: 'Zur Startseite',
  },
  /** The window „Gliederung“ when the middle has no structure to show. */
  outline: {
    noProject: 'Kein Projekt geöffnet.',
    kit: 'Der Baukasten hat keine Gliederung. Sie zeigt die Struktur einer Tabelle in der Mitte.',
    none: 'Was in der Mitte steht, hat keine Gliederung. Sie zeigt die Struktur einer Tabelle in der Mitte.',
  },
  /** The two side rails: their names and the places they open. */
  rails: {
    left: 'Leiste links',
    right: 'Leiste rechts',
    expand: 'Ausklappen',
    collapse: 'Einklappen',
    workflow: 'Workflow',
    project: 'Projekt',
    files: 'Dateien',
    openItems: 'Offene Punkte',
    search: 'Suche',
    info: 'Info',
    pdfTool: 'PDF-Werkzeug',
    converter: 'Wandler',
  },
  /** The two views of the window „Stationen“, two buttons in its title line. */
  stationsView: { group: 'Sortierung', stationen: 'Reihenfolge', kategorie: 'Bausteinart', datenart: 'Datenart' },
  /** At the right end of the status line: the frame is one example surface; short when the line is narrow. */
  example: { long: 'Beispiel-Oberfläche', short: 'Beispiel' },
  /** The menu ☰ at the left of the top bar. No examples: a demo project is opened like any other. */
  menu: {
    button: 'Menü',
    name: 'Projekt',
    /** The LV list with its search (opened from the Projekt-Browser's head). */
    lv: (name: string) => `LV wechseln (${name}) …`,
    lvSearch: 'VE suchen …',
    recent: 'Zuletzt geöffnet',
    saveAs: 'Speichern unter …',
    savedAs: (name: string) => `Kopie gespeichert: ${name}`,
    link: 'Ablage verknüpfen …',
    linked: (name: string) => `Ablage verknüpft: ${name}`,
    noFolder: 'Dieser Browser kann keinen Ordner verknüpfen (Chrome oder Edge können es).',
    settings: 'Einstellungen',
    newProject: 'Neues Projekt',
    open: 'Projekt öffnen …',
    save: 'Speichern',
    noProject: 'Es ist kein Projekt offen.',
    /** The LV's undo history (the store's `undoLv`/`redoLv`), one step at a time. */
    undo: 'Rückgängig',
    redo: 'Wiederholen',
    undoKey: 'Strg+Z',
    redoKey: 'Strg+Y',
    nothingToUndo: 'Es gibt nichts rückgängig zu machen.',
    nothingToRedo: 'Es gibt nichts zu wiederholen.',
    /** While a cell of the LV grid is being edited, its field has Strg+Z; the two entries wait. */
    cellOpen: 'Erst die Eingabe in der Zelle abschließen (Enter) oder verwerfen (Esc).',
    /** The page „Dateien“ (what is loaded, and the shared `FilingTool`: folder, files, folder plan, backups). */
    folder: 'Projektordner …',
    /** The page „Gliederung und Nummerierung“ of the open LV (the shared `StructureEditor`). */
    structure: 'Gliederung und Nummerierung …',
    /** The info view (`AboutLvStudio`, fixed wording) in a window. */
    about: 'Über LV-Studio',
  },
  /** The right of the top bar. */
  top: {
    /** The program's name beside ☰. */
    name: 'LV-Studio',
    /** Undo, redo and save in the top bar. */
    actions: 'Bearbeiten',
    hints: 'Hinweise',
    search: 'Suchen und Befehle',
    searchKey: 'Strg K',
    searchTip: 'Suchen und Befehle (Strg+K)',
    /** The sign button between the window switches and full screen: its name says where it leads. */
    toDark: 'Dunkel',
    toLight: 'Hell',
  },
  /** The LV after „LV-Studio ▾“: its name with a list of every LV of the project. */
  lv: {
    tip: (name: string) => `LV „${name}“: anderes LV wählen`,
    list: 'LVs des Projekts',
    search: 'LV suchen',
    none: 'Kein LV gefunden',
    /** An LV whose Workflows need work: the count beside its name, and in its name. */
    work: (n: number) => `${n} ${n === 1 ? 'Workflow braucht' : 'Workflows brauchen'} Arbeit`,
    newLv: 'Neues LV',
    newName: 'Name des neuen LV',
  },
  /** The plus behind the Workflow tabs: the Workflows this LV does not have yet. */
  add: {
    tip: 'Workflow hinzufügen',
    none: 'Alle Workflows sind angelegt',
    /** The palette's whole Workflows (entries of kind phase), and a palette file. */
    palette: 'Aus der Palette',
    file: 'Aus Datei laden …',
    /** An entry of kind workflow is one Station: the plus does not put it in. */
    station: (name: string) => `„${name}“ ist eine Station: im Baukasten einsetzen.`,
    /** A second LV-Erstellung is refused until the engine allows one. */
    lvExists: (lv: string) => `LV-Erstellung gibt es in ${lv} schon.`,
    unknown: 'Dieser Eintrag ist nicht in der Palette.',
  },
  /** Another LV without the open Workflow: one line in the middle and the button that creates it. */
  missing: {
    line: (workflow: string, lv: string) => `${workflow} gibt es in ${lv} noch nicht.`,
    create: (workflow: string) => `${workflow} anlegen`,
  },
  /** The Beta's cut: the mark in the top bar, and what is not in the Beta. */
  /** „Oberfläche öffnen“ or a jump to the page already shown. */
  shownAlready: (name: string | null) => (name ? `${name} ist schon offen.` : 'Diese Seite ist schon offen.'),
  beta: {
    mark: (version: string) => `Beta ${version}`,
    markTip: 'Diese Fassung ist eine Beta: was noch nicht dabei ist, steht als „in Vorbereitung“.',
    pageOut: (page: string) => `${page} ist in der Beta nicht dabei (in Vorbereitung).`,
    workflowOut: (workflow: string) => `${workflow} ist in der Beta nicht dabei (in Vorbereitung).`,
    /** The plus when only Vergabe or Abrechnung are missing: „Alle Workflows sind angelegt“ would not be true. */
    plusNone: 'Eigene Workflows und weitere Workflow-Vorlagen kommen nach der Beta.',
  },
  /** The Fahrplan's legend, opened by a button in the window's title line. */
  legend: { label: 'Legende', open: 'Legende des Fahrplans zeigen', close: 'Legende schließen (Esc)' },
  /** „Einpassen“ in the Fahrplan's title line: the whole plan in the window, even below 60 %. */
  fit: {
    label: 'Einpassen',
    on: 'Den ganzen Fahrplan ins Fenster einpassen, auch kleiner als 60 %',
    off: 'Wieder lesbar zeigen: nicht kleiner als 60 %, das Fenster rollt',
  },
  /** The LV grid in the middle and its row parts in „Eigenschaften“. */
  lvGrid: LV_GRID,
  empty: {
    title: 'Kein Projekt offen',
    text: 'Ein Projekt öffnen, ein neues anlegen oder ein Beispiel laden.',
    newName: 'Neues Projekt',
    newTrade: 'Gewerk 1',
    create: 'Neues Projekt',
    open: 'Projekt öffnen …',
    /** Loads the bundled example; with several, opens their list. */
    example: 'Beispiel laden',
    exampleTip: (name: string, shows: string) => `${name}: ${shows}`,
  },
  /** Said in the middle where the frame has no screen yet. */
  notYet: {
    track: 'Diesen Workflow zeigt LV-Studio in dieser Version noch nicht.',
    page: (title: string) => `${title}: diese Seite ist in dieser Version von LV-Studio noch in Vorbereitung.`,
  },
  back: '← zurück zum Baustein',
  /** The way back from a page opened from the top bar or the menu. */
  backToTable: '← zurück zur Tabelle',
  /**
   * The tab and the page „Dateien“: the project's files on one page — „Geladen“ (what the LVs
   * have loaded), then „Ablage“ (the project folder, its files, the folder plan and the backups).
   */
  documents: { tab: 'Dateien', title: 'Dateien', filing: 'Ablage' },
  message: {
    created: 'Neues Projekt angelegt',
    opened: (name: string) => `${name} geöffnet`,
    notOpened: (name: string, reason: string) => `${name} nicht geöffnet: ${reason}`,
    close: 'Meldung schließen',
  },
};

/** The shared Gliederung of an LV (titles and positions) in the window „Gliederung“. */
export const OUTLINE_WORDS: LvOutlineWords = {
  tree: 'Gliederung des LV',
  count: (n) => (n === 1 ? '1 Pos.' : `${n.toLocaleString('de-DE')} Pos.`),
  open: (name) => `${name} aufklappen`,
  close: (name) => `${name} zuklappen`,
  empty: 'Das LV hat noch keine Titel und keine Positionen.',
  noText: '(ohne Kurztext)',
};

/** The Projekt-Browser in the window „Projekt“. */
export const BROWSER_WORDS: ProjectBrowserWords = {
  tree: 'Workflows des Projekts',
  order: 'Ordnung',
  byAva: 'nach AVA',
  byVe: 'nach VE',
  wide: 'projektweit',
  all: 'alle VEs',
  ve: (name, costGroup) => (costGroup ? `VE ${costGroup} ${name}` : `VE ${name}`),
  open: (name) => `${name} aufklappen`,
  close: (name) => `${name} zuklappen`,
  addVe: '+ VE',
  empty: 'leer',
};

/** The window „Projekte“. */
export const PROJECTS_WORDS: ProjectsWords = {
  list: 'Projekte in diesem Browser',
  none: 'Noch kein Projekt in diesem Browser gespeichert.',
  edited: (date) => `zuletzt ${date.split('-').reverse().join('.')}`,
  facts: 'Kurzinfos des Projekts',
  name: 'Projekt',
  ves: 'VEs',
  phases: 'Phasen',
  folder: 'Ablage-Ordner',
  noFolder: 'nicht verknüpft',
};
