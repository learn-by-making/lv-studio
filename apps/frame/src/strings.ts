/**
 * The words of the layout "frame". German, impersonal. The shared parts take
 * their own words from `TEXTS` in `@lv-studio/gemeinsam`; these are the frame's: the window buttons,
 * the dock's title line, the tabs, the LV grid, the status line, the top bar's menu and buttons, the
 * start without a project.
 */
import type {
  DemoWords,
  DockRepair,
  DockWords,
  DockZone,
  NoticesWords,
  ProjectBrowserWords,
  StatusLineWords,
  TabStripWords,
  TopTabsWords,
  WorkflowPropertiesWords,
  BlockTabsWords,
} from '@lv-studio/gemeinsam/dock';
import type { HintWords } from '@lv-studio/gemeinsam/controls';
import type { LvGridWords, LvOutlineWords, OutlineMoveWords } from '@lv-studio/gemeinsam/lv';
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
  // The tooltip of the sign of the place the window has now (14 Dec 2026: the sign is drawn quietly, the word says it).
  at: { top: 'oben angedockt: hier steht es', left: 'links angedockt: hier steht es', bottom: 'unten angedockt: hier steht es', right: 'rechts angedockt: hier steht es', float: 'schwebend: so steht es' },
  large: { label: 'Vollbild: über die ganze Mitte', sign: '⤢' },
  unlarge: { label: 'Vollbild verlassen (Esc)', sign: '⤡' },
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
 * The window „Workflow“. Words on screen: the track is the Workflow, a Workflow node and a block
 * inside it each a Baustein (never „Station“, NB1.8), a Gewerk an LV.
 */
export const TAB_WORDS: TabStripWords = {
  workflows: 'Bausteine',
  stations: 'Bausteine darin',
  noWorkflows: 'Kein LV geöffnet',
  noStations: 'keine Bausteine',
  workflowWithoutStations: 'keine Bausteine',
  outside: 'Ohne Workflow',
  // The heads of the sorting „Zustand“ (NE16.8): what needs the planner first.
  stateGroups: { fehler: 'Fehler', pruefen: 'zu prüfen', veraltet: 'nicht aktuell', offen: 'offen', fertig: 'fertig', geplant: 'geplant' },
};

/** Moving in the outline, the table's and the window „Gliederung“'s words: the steps, their keys (for a Gliederungspunkt), the drop's note. */
const OUTLINE_MOVES: OutlineMoveWords = {
  steps: { up: 'Nach oben', down: 'Nach unten', out: 'Eine Ebene höher', in: 'Eine Ebene tiefer' },
  keys: { up: 'Alt+Umschalt+↑', down: 'Alt+Umschalt+↓', out: 'Alt+Umschalt+←', in: 'Alt+Umschalt+→' },
  drop: 'Ablegen:',
  refused: '⊘ Nicht möglich:',
};

/** The words of the shared LV grid (`LvGridWords`): plain impersonal German, most of them Stapel's. */
const LV_GRID: LvGridWords = {
  // „Tabelle | Baum“ as two buttons, the long text a column to switch on.
  views: {
    group: 'Ansicht',
    names: { tabelle: 'Tabelle', baum: 'Baum' },
    tips: {
      tabelle: 'Das LV als Tabelle',
      baum: 'Das LV als Baum: Gliederungspunkte zum Aufklappen, Menge, EP, GP; ein Doppelklick öffnet die Position',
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
  // Gliederungspunkte from the grid: insert, rename, delete, move (menu, keys, drag); a text between positions.
  outline: {
    button: 'Gliederung',
    tip: 'Gliederung: Gliederungspunkte, OZ-Maske und neu nummerieren',
    panel: 'Gliederung und Nummerierung',
    close: 'Schließen',
    uneven: 'Hinweis zur Gliederung:',
    group: 'Gliederungspunkt einfügen',
    menu: 'Gliederungspunkt',
    insert: { before: 'Gliederungspunkt davor', after: 'Gliederungspunkt danach', sub: 'Gliederungspunkt darunter' },
    tips: {
      before: 'Einen Gliederungspunkt vor dem Gliederungspunkt der Zeile einfügen',
      after: 'Einen Gliederungspunkt nach dem Gliederungspunkt der Zeile einfügen',
      sub: 'Einen Gliederungspunkt eine Ebene tiefer einfügen; hält der Gliederungspunkt Positionen, wandern alle hinein',
    },
    noTitle: 'Keine Zeile gewählt: erst eine Position anklicken.',
    menuHead: (oz, name) => `Gliederungspunkt ${oz} ${name}`.trim(),
    rename: 'Umbenennen',
    renameTip: 'Den Namen in der Zeile ändern (auch: Doppelklick auf den Namen); Enter übernimmt, Esc bricht ab',
    renameField: (oz) => `Name des Gliederungspunkts ${oz}`,
    remove: 'Löschen',
    removeTip: 'Den Gliederungspunkt mit den Gliederungspunkten darunter löschen; hält er Positionen, sagt LV-Studio, warum nicht',
    moves: OUTLINE_MOVES,
    textBetweenTips: {
      before: 'Einen Text vor diese Position stellen, zwischen die Positionen; er öffnet sich als Seite',
      after: 'Einen Text nach dieser Position stellen, zwischen die Positionen; er öffnet sich als Seite',
    },
    textBeside: { before: 'Text davor', after: 'Text danach' },
    textBesideTips: {
      before: 'Einen Text ohne OZ vor diesen Gliederungspunkt stellen; er öffnet sich als Seite',
      after: 'Einen Text ohne OZ nach diesem Gliederungspunkt und allem darunter stellen; er öffnet sich als Seite',
    },
    textStart: 'Text am Anfang des LV',
    textStartTip: 'Einen Text ohne OZ vor den ersten Gliederungspunkt stellen; er öffnet sich als Seite',
    textRow: {
      word: 'Text',
      empty: 'ohne Text',
      tip: 'Text ohne OZ · Doppelklick oder Enter öffnet ihn · Ziehen verschiebt · Alt+↑/↓ nach oben oder unten · Alt+Umschalt+←/→ eine Ebene höher oder tiefer · Entf löscht',
      menuHead: (where) => `Text ${where}`,
      open: 'Öffnen',
      openTip: 'Den ganzen Text als Seite öffnen und dort bearbeiten',
      remove: 'Löschen',
      removeTip: 'Den Text löschen; Rückgängig holt ihn zurück',
    },
    document: {
      // One kind of text, one word (NE1b.1, 10.12.2026): beside Gliederungspunkte and between positions.
      kinds: { text: 'Text', between: 'Text' },
      at: (oz, title) => `Position ${oz} in Gliederungspunkt ${title}`,
      field: (kind) => `${kind}: der ganze Text`,
      empty: 'ohne Text',
      back: 'Zur Tabelle',
      backTip: 'Zurück zur Tabelle (Esc); was geändert ist, wird dann geschrieben, ein Schritt zum Rückgängigmachen',
      gone: 'Text nicht mehr im LV',
      // a text between positions by its OZ („Text 1.01.0015“), a text beside Gliederungspunkte by its place
      subject: (_kind, at) => `Text ${at}`,
      // in the file's name the OZ or the place alone: the pattern adds „Text“ („…_1.01.0015_Text.docx“, NF5i)
      fileSubject: (_kind, at) => at,
    },
    preview: {
      head: 'Vorschau',
      ozNew: 'OZ neu',
      changed: (oz) => `→ ${oz}`,
      fresh: 'neu',
      summary: (titles, positions) =>
        [
          titles > 0 ? `${titles === 1 ? '1 Gliederungspunkt bekommt' : `${titles} Gliederungspunkte bekommen`} eine neue OZ` : '',
          positions > 0 ? `${positions === 1 ? '1 Position bekommt' : `${positions} Positionen bekommen`} eine neue OZ` : '',
        ]
          .filter(Boolean)
          .join(', '),
      mask: (level) => `die OZ-Maske bekommt Ebene ${level}`,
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
    kindSigns: { bedarf: 'B', wahl: 'W', zulage: 'Z', ausfuehrungsbeschreibung: 'A', text: 'T' },
    kindNames: {
      normal: 'Normalposition',
      bedarf: 'Bedarfsposition',
      wahl: 'Wahlposition',
      zulage: 'Zulageposition',
      ausfuehrungsbeschreibung: 'Ausführungsbeschreibung',
      text: 'Text',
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
    stand: 'Seit Stand',
  },
  colNames: { unit: 'Mengeneinheit', stand: 'Seit dem letzten Stand des LV' },
  // A missing value is the en dash, bold and red (frame.css); its name stays „fehlt“.
  missing: '–',
  missingName: 'fehlt',
  checkMarks: { label: 'Prüfmarken', tip: 'Fehlende Werte und Prüfmarken hervorheben' },
  // Prüfmarken set by hand: „!“ bold in the one red, named „Prüfmarke“ and its note.
  marks: {
    sign: '!',
    name: (notes) => (notes.length === 0 ? 'Prüfmarke' : `Prüfmarke: ${notes.join('; ')}`),
    head: 'Prüfmarken',
    none: 'keine Prüfmarke',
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
  fromRooms: (n, one, many) => `aus ${n} ${n === 1 ? one : many}`,
  subject: { raum: 'Raum', tuer: 'Tür', einbau: 'Einbau', bauteil: 'Bauteil' },
  subjects: { raum: 'Räumen', tuer: 'Türen', einbau: 'Einbauten', bauteil: 'Bauteilen' },
  skipped: (n) => `${n} übersprungen`,
  status: { konflikt: 'Konflikt', manuell: 'von Hand', geaendert: 'geändert', neu: 'neu' },
  titleCount: (n) => `${n} Position${n === 1 ? '' : 'en'}`,
  expand: (title) => `${title} aufklappen`,
  collapse: (title) => `${title} zuklappen`,
  sum: 'Summe netto',
  titleSum: (oz: string, name: string) => `Summe ${oz} ${name}`.trim(),
  noPrices: 'noch keine Preise',
  unlockAsk: (n) => `berechnet aus ${n} ${n === 1 ? 'Zeile' : 'Zeilen'}. Enter: von Hand überschreiben, Esc: lassen`,
  reasonLabel: 'Grund / Quelle',
  reasonHint: 'Nach Wunsch. Enter übernimmt, Esc bricht ab.',
  moreColumns: (n) => `+ ${n} ${n === 1 ? 'Spalte' : 'Spalten'}`,
  hiddenColumns: (names) => `Ausgeblendet: ${names}`,
  hiddenHead: 'Ausgeblendet, die Breite reicht nicht',
  hiddenNote: 'Eine gezeigte Spalte macht die Tabelle breiter als das Fenster; sie rollt dann waagrecht.',
  showColumn: 'zeigen',
  hideColumn: (name) => `Spalte ${name} wieder ausblenden`,
  resize: (name) => `Breite der Spalte ${name}: ziehen, Doppelklick setzt zurück`,
  grip: 'Zeile verschieben: am Griff ziehen, auch in einen anderen Gliederungspunkt (Alt kopiert), oder Alt + Pfeil nach oben oder unten',
  noLv: 'Noch kein LV.',
  noHit: '0 Treffer',
  partial: 'Offene Bausteine',
  // The keys are the table's tooltip, not a line under it (no explaining text on the surface).
  keys: 'Pfeiltasten bewegen · Enter bearbeitet · Esc bricht ab · Tab nächste Zelle · Entf löscht · + neue Position · ! Prüfmarke · Strg+X/C/V/D · am Griff ziehen verschiebt, Alt kopiert · Alt+↑/↓ verschiebt Positionen · Alt+Umschalt+Pfeil verschiebt den Gliederungspunkt · Menütaste oder Umschalt+F10: Menü der Zeile',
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
      columnsTip: 'Spalten zeigen oder ausblenden; OZ, Kurztext, Menge, ME, EP und GP bleiben immer',
    },
  },
  sumOf: (lv: string) => `Summe LV ${lv}`,
  head: {
    fold: (next: number, depth: number) => (next === 0 ? 'Nur Ebene 1 zeigen' : next === depth ? 'Alles aufklappen' : `Aufklappen bis Ebene ${next}`),
    filter: 'Filter',
    search: 'Suchen (Strg+F)',
    plus: 'Einfügen: Gliederungspunkt, Spalte',
    column: 'Spalte …',
  },
  folds: {
    group: 'Ansicht der Gliederung',
    names: { titel: 'Nur die Gliederungspunkte', einzeln: 'Gliederungspunkte einzeln öffnen', offen: 'Ganzes LV offen' },
    tips: {
      titel: 'Nur die Gliederungspunkte: alle zu, ein Klick auf einen öffnet ihn',
      einzeln: 'Einzeln: ein Gliederungspunkt ist offen, ein Klick auf einen anderen öffnet ihn und schließt den ersten',
      offen: 'Ganzes LV: alle Gliederungspunkte offen',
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
    newTitle: 'Neuer Gliederungspunkt',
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
    noFormula: 'von Hand, ohne Rechnung',
    lumpSum: 'pauschal',
    lumpSumTip: 'Pauschal: die Menge ist 1, die Zeilen sagen, was sie abdeckt',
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
    noHistory: 'keine Änderung',
    conflictHead: (field) => `Konflikt: ${field}`,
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
    noPosition: 'Position nicht im LV',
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
  none: 'keine Hinweise',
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
    tip: (n, w) => `${w}: ${n} ${n === 1 ? 'Baustein braucht' : 'Bausteine brauchen'} Arbeit. Dorthin wechseln`,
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
  noInputs: 'keine Eingänge',
  noOutputs: 'kein Ausgang',
  free: 'frei',
  files: 'Datei',
  noFiles: 'keine Ergebnisdateien',
  notReachable: 'nicht im offenen Workflow',
  notReachableTip: 'Die Einstellungen dieses Bausteins lassen sich hier nicht ändern: er liegt nicht im offenen Workflow. Über „Zum Baustein“ stehen sie hier.',
  toStation: 'Zum Baustein',
  unknown: 'nicht im offenen Workflow',
  explanation: 'Erklärung',
  explanationMore: 'Mehr dazu',
};

export const WORKFLOW_PROPERTIES_WORDS: WorkflowPropertiesWords = {
  type: 'Workflow',
  kind: 'Art',
  lv: 'LV',
  projectWide: 'ganzes Projekt',
  stations: 'Bausteine',
  stationsCount: (inner, boundaries) => {
    const named = [boundaries.in ? 'IN' : null, boundaries.out ? 'OUT' : null].filter(Boolean).join(' und ');
    if (!named) return String(inner);
    return inner === 0 ? `nur ${named}` : `${inner}, dazu ${named}`;
  },
  station: 'Baustein',
  workflows: 'Workflows',
  workflow: 'Workflow',
  within: 'Steht in',
  none: 'Kein Workflow offen',
  phase: 'Phase',
  locked: 'Phase gesperrt: entsperren',
  open: 'Phase nicht gesperrt: sperren',
};

/** The Ablage (KA3): every file loaded at IN, per LV. */
export const LOADED_STANDS_WORDS: LoadedStandsWords = {
  title: 'Ablage',
  files: 'Dateien',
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
  close: (label) => `Workflow „${label}“ löschen`,
};

export const T = {
  app: 'LV-Studio',
  /** The occasion a recalculation names in the log. */
  occasion: 'Rahmen',
  windows: {
    workflow: 'Workflow',
    fahrplan: 'Fahrplan',
    baukasten: 'Baukasten',
    eigenschaften: 'Eigenschaften',
    verlauf: 'Verlauf',
    gliederung: 'Gliederung',
    /** The window by its id (`projekt`), as a repair of a stored arrangement names it: its name is its head's. */
    projekt: 'Projekt-Browser',
    /** The Projekt-Browser's head, its rail entry and its tooltip: one name (the maintainer, 14 Dec 2026). */
    projektBrowser: 'Projekt-Browser',
    dateien: 'Dateien',
    offenePunkte: 'Offene Punkte',
    /** The guided demo of an example (NE5.4), in the right rail while it runs. */
    demo: 'Demo',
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
    /** The choice of the skin; on the surface the word is „Aussehen“ (the maintainer, 14 Dec 2026: not everyone knows „Skin“). */
    skin: 'Aussehen',
    /** The skins' names as shown: working names, no product's name. */
    skins: { standard: 'Standard', 'system-os': 'System OS', 'system-ms': 'System MS', architekt: 'Architekt' },
    skinTip: 'Nur System MS hat keine dunkle Ansicht: es bleibt bei „Dunkel“ hell, im dunklen Rahmen.',
    density: 'Dichte',
    densities: { kompakt: 'Kompakt', komfort: 'Komfort' },
    /** The switch „Hinweise“ (NF8a): the floating hints and every explaining text still shown (a block's help, a step's sentence). */
    hints: 'Hinweise',
    onOff: { an: 'an', aus: 'aus' },
    layout: 'Layout',
    reset: 'Layout zurücksetzen',
    resetDone: 'Die Fenster stehen wieder an ihrem Anfangsplatz.',
    /** KA2.7: the page „Eigene Einstellungen“ (Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank). */
    ownSettings: 'Eigene Einstellungen',
    ownSettingsOpen: 'Eigene Einstellungen öffnen',
    ownSettingsTip: 'Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben und Preisdatenbank: für alle eigenen Projekte, keine Bausteine. Sie öffnen sich in der Mitte, wenn ein Projekt offen ist.',
    own: 'Benutzerdefiniert',
    /** „Eigenes Logo“ (`LogoSetting`, in LV-Studio, Wandler and PDF-Werkzeug alike): the logo and the text in use now, the learnbymaking ones at the start. */
    logo: 'Eigenes Logo',
    logoStandard: 'Standard (learnbymaking)',
    logoLoad: 'Logo laden …',
    logoLoadTip: 'PNG, JPEG, WebP oder SVG bis 200 KB; es steht unten in der linken Leiste und bleibt in diesem Browser.',
    logoReset: 'zurücksetzen',
    logoResetTip: 'Zurück zum Logo von learnbymaking mit „learnbymaking“ daneben',
    logoText: 'Text daneben',
    logoTextTip: 'Steht nur bei ausgeklappter Leiste neben dem Logo; leer: kein Text',
    /** The person's initials (Benutzerdefiniert), remembered in this browser; the PDF-Werkzeug's stamps, comments and replies carry them. */
    initials: 'Kürzel',
    initialsHint: 'Initialen',
    initialsTip: 'Die Initialen der Person, die hier arbeitet. Sie bleiben in diesem Browser; Stempel, Kommentare und Antworten im PDF-Werkzeug tragen sie. Ohne Kürzel tragen sie keine.',
    keys: 'Tastenkürzel',
    /** What each key of the list does; the keys themselves are the chords that bind them (`keys.ts`, NE17). */
    keyWords: {
      palette: 'Suche und Befehle',
      search: 'in der Tabelle suchen',
      undo: 'Rückgängig',
      redo: 'Wiederholen',
      mark: 'Prüfmarke an der Zelle',
      escape: 'Vollbild verlassen, Liste schließen',
    },
  },
  /**
   * „Eigenschaften“ of the project and of a VE (a click on its line in the Projekt-Browser), and the
   * Workflow's way to the table's Gliederung.
   */
  properties: {
    project: 'Projekt',
    phases: 'Phasen des Projekts',
    /** The project's facts under its name (14 Dec 2026: from the window „Projekte“, which went): its VEs and its linked folder. */
    facts: 'Kurzinfos des Projekts',
    ves: 'VEs',
    folder: 'Ablage-Ordner',
    noFolder: 'nicht verknüpft',
    noProject: 'Kein Projekt geöffnet.',
    ve: 'Vergabeeinheit',
    veName: 'Name',
    veCostGroup: 'Kostengruppe',
    veGone: 'VE nicht mehr im Projekt',
    tableOutline: 'Gliederung der Tabelle',
    tableOutlineLink: 'in den Eigenschaften der Tabelle …',
  },
  /** The logo at the foot of the left rail: the standard mark's word and name, and what is said about an own logo. */
  logo: {
    word: 'learnbymaking',
    mark: 'Logo learnbymaking',
    own: 'Eigenes Logo',
    wrongType: (name: string) => `„${name}“ ist kein Logo, das LV-Studio zeigen kann: PNG, JPEG, WebP oder SVG.`,
    tooLarge: (name: string, kb: number, max: number) => `„${name}“ ist ${kb} KB groß; ein Logo darf höchstens ${max} KB haben, damit dieser Browser es behalten kann.`,
    unreadable: (name: string) => `„${name}“ ließ sich nicht lesen.`,
    notKept: 'Dieser Browser behält das Logo nicht: es steht nur bis zum nächsten Öffnen da.',
    loaded: (name: string) => `Logo „${name}“ geladen.`,
    reset: 'Unten links steht wieder das Logo von learnbymaking.',
  },
  /** The frame of the standalone tools (`tool-frame.tsx`): the documents as tabs in the top bar, its windows. */
  tool: {
    documents: 'Geöffnete Dokumente',
    close: (label: string) => `${label} schließen`,
    about: (name: string) => `Über ${name}`,
    /** A tab named by hand (the Wandler's): the entry of its menu, the field's name, the menu's name. */
    rename: 'Umbenennen',
    renameKeys: 'F2',
    renameField: (label: string) => `Name des Tabs „${label}“`,
    menu: (label: string) => `Tab „${label}“`,
  },
  /** The status line's density at its right end. */
  densityWord: (name: string) => `Dichte: ${name}`,
  /** The two tabs of the window „Dateien“. */
  /** „+ VE“ under the Projekt-Browser. */
  browser: { newName: 'Name der neuen VE', create: 'anlegen', created: (name: string) => `VE „${name}“ angelegt.` },
  /** The window „Baukasten“ (NF2). */
  kit: {
    /** In the middle's head, while a page opened from the Baukasten that filled the middle is shown (D5). */
    back: 'zurück zum Baukasten',
    /** The Baukasten while no project is open: the state, and the way to the start page. */
    noProject: 'Kein Projekt offen',
    /** The one wording of the way home: here, the tooltip of the name in the top bar and the entry in ☰ (14 Dec 2026). */
    toStart: 'Zur Startseite',
  },
  /**
   * „Zur Startseite“ (14 Dec 2026): the open project closes. With unsaved work (`projectUnsavedNow`) the question
   * first, on a small sheet under the name in the top bar.
   */
  leave: {
    ask: (name: string) => `„${name}“ hat ungespeicherte Änderungen. Vor dem Schließen speichern?`,
    save: 'Speichern',
    discard: 'Nicht speichern',
    cancel: 'Abbrechen',
    closed: (name: string) => `„${name}“ geschlossen.`,
  },
  /** The window „Gliederung“ when the middle has no structure to show. */
  outline: {
    noProject: 'Kein Projekt geöffnet.',
    /** The Baukasten or a page in the middle: nothing with a structure to show. */
    none: 'keine Gliederung',
    /** The head's subject while the PDF-Werkzeug is shown. */
    layers: 'Ebenen',
  },
  /** The two side rails: their names and the places they open. */
  rails: {
    left: 'Leiste links',
    right: 'Leiste rechts',
    expand: 'Ausklappen',
    collapse: 'Einklappen',
    workflow: 'Workflow',
    files: 'Dateien',
    openItems: 'Offene Punkte',
    search: 'Suche',
    info: 'Info',
    pdfTool: 'PDF-Werkzeug',
    converter: 'Wandler',
  },
  /** The three views of the window „Workflow“, buttons in its title line. */
  stationsView: { group: 'Sortierung', ablauf: 'Ablauf', art: 'Art', zustand: 'Zustand' },
  /** At the right end of the status line: the frame is one example surface; short when the line is narrow. */
  example: { long: 'Beispiel-Oberfläche', short: 'Beispiel' },
  /** The menu ☰ at the left of the top bar. No examples: a demo project is opened like any other. */
  menu: {
    button: 'Menü',
    name: 'Projekt',
    /** The LV list with its search (opened from the Projekt-Browser's head). */
    lv: (name: string) => `LV wechseln (${name}) …`,
    lvSearch: 'VE suchen …',
    /** The list of projects (14 Dec 2026: the one, since the window „Projekte“ went): all this browser knows, the open one marked. */
    recent: 'Zuletzt geöffnet',
    /** The tooltip of a project there: when it was last edited (a date `2026-12-14` said `14.12.2026`). */
    recentEdited: (date: string) => `zuletzt bearbeitet ${date.split('-').reverse().join('.')}`,
    /** The tooltip of the open project there: it is open already, a click changes nothing. */
    recentOpen: 'geöffnet',
    saveAs: 'Speichern unter …',
    savedAs: (name: string) => `Kopie gespeichert: ${name}`,
    link: 'Ablage verknüpfen …',
    linked: (name: string) => `Ablage verknüpft: ${name}`,
    /** The hint when „Ablage verknüpfen …“ is chosen in a browser without a folder dialog (NF8a: not said before). */
    noFolder: 'Dieser Browser kann keinen Ordner verknüpfen. Chrome oder Edge können es.',
    /** The switch „Hinweise“ with its check mark (NF8a). */
    hints: 'Hinweise zeigen',
    settings: 'Einstellungen',
    newProject: 'Neues Projekt',
    open: 'Projekt öffnen …',
    save: 'Speichern',
    noProject: 'Es ist kein Projekt offen.',
    /** The LV's undo history (the store's `undoLv`/`redoLv`), one step at a time. */
    undo: 'Rückgängig',
    redo: 'Wiederholen',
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
    /** The floating hint at the Workflow tabs, on the first arrival at a project that shows them (`leiste.workflows`). */
    tabsHint: 'Jeder Tab ist ein Workflow dieser VE. Das Plus fügt einen hinzu, das Kreuz entfernt ihn.',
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
    /** NE6: the fertigen Workflows (GLOSSARY „Fertiger Workflow“) and an empty one, at any time, into the LV-Erstellung. */
    defaults: 'Fertige Workflows',
    empty: 'Leerer Workflow …',
    emptyTip: 'Einen Workflow mit eigenem Namen anlegen, nur mit IN und OUT',
    emptyName: 'Name des Workflows',
    emptyCreate: 'anlegen',
    added: (name: string) => `Workflow „${name}“ hinzugefügt.`,
    /** The palette's whole Workflows (entries of kind phase), and a palette file. */
    palette: 'Aus der Palette',
    file: 'Aus Datei laden …',
    /** An entry of kind workflow is one Workflow node, a Baustein: the plus does not put it in, and says why without pointing elsewhere (NB1.6, NB1.8). */
    station: (name: string) => `„${name}“ ist ein Baustein, kein Workflow.`,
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
    /** The plus when only Vergabe or Abrechnung are missing: „Alle Workflows sind angelegt“ would not be true (the fertigen and empty Workflows stand above it). */
    plusNone: 'Vergabe und Abrechnung: in Vorbereitung',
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
    newName: 'Neues Projekt',
    newTrade: 'Gewerk 1',
    create: 'Neues Projekt',
    open: 'Projekt öffnen …',
    /** Opens the list of the bundled examples. */
    example: 'Beispiel laden',
    exampleTip: (name: string, shows: string) => `${name}: ${shows}`,
    /** The two ways to open an example (NE5.1): led through from the start, or finished. */
    demoStart: 'Demo starten',
    demoStartTip: (name: string) =>
      `${name} als Demo: das Projekt mit seinen Workflows, die Dateien schon in der Ablage, noch nichts gerechnet; das Fenster „Demo“ führt Schritt für Schritt bis zur Ausgabe des LV.`,
    finished: 'Fertiges Beispiel ansehen',
    finishedTip: (name: string) => `${name} fertig gerechnet: das LV und seine Ausgabe.`,
  },
  /** Said in the middle where the frame has no screen yet. */
  notYet: {
    track: 'in Vorbereitung',
    trackTip: 'Diesen Workflow zeigt LV-Studio in dieser Version noch nicht.',
    page: (title: string) => `${title}: diese Seite ist in dieser Version von LV-Studio noch in Vorbereitung.`,
  },
  back: '← zurück zum Baustein',
  /** The way back from a page opened on the page „Eigene Einstellungen“ (the Preisdatenbank, the Bauteilvorgaben …). */
  backToOwnSettings: '← zurück zu „Eigene Einstellungen“',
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

/** The shared Gliederung of an LV (Gliederungspunkte, texts beside them, positions) in the window „Gliederung“. */
export const OUTLINE_WORDS: LvOutlineWords = {
  tree: 'Gliederung des LV',
  count: (n) => (n === 1 ? '1 Pos.' : `${n.toLocaleString('de-DE')} Pos.`),
  open: (name) => `${name} aufklappen`,
  close: (name) => `${name} zuklappen`,
  empty: 'keine Gliederungspunkte, keine Positionen',
  noText: '(ohne Kurztext)',
  emptyText: 'ohne Text',
  text: 'Text',
  keys: 'Ziehen verschiebt, auch auf eine andere Ebene · Alt+↑/↓ nach oben oder unten · Alt+Umschalt+←/→ eine Ebene höher oder tiefer · ein Klick auf einen Text öffnet ihn',
  moves: OUTLINE_MOVES,
};

/** The Projekt-Browser in the window „Projekt“. */
export const BROWSER_WORDS: ProjectBrowserWords = {
  tree: 'Workflows des Projekts',
  order: 'Ordnung',
  byVe: 'nach VE',
  byAva: 'nach AVA',
  wide: 'projektweit',
  all: 'alle VEs',
  ve: (name, costGroup) => (costGroup ? `VE ${costGroup} ${name}` : `VE ${name}`),
  open: (name) => `${name} aufklappen`,
  close: (name) => `${name} zuklappen`,
  addVe: '+ VE',
  rename: (name) => `Name der VE ${name}`,
  empty: 'leer',
};

/** The window „Demo“: the guided demo of an example (NE5.4). */
export const DEMO_WORDS: DemoWords = {
  steps: 'Schritte der Demo',
  progress: (done, all) => `${done} von ${all} Schritten erledigt`,
  done: 'erledigt',
  open: 'offen',
  number: (n) => `${n}.`,
  show: 'Zeig mir, wo',
  showTip: 'Den Ort dieses Schritts zeigen und markieren: das Zeichen, die Seite oder den Baustein, in „Eigenschaften“ gewählt',
  back: 'zurück',
  next: 'weiter',
  end: 'Demo beenden',
  endTip: 'Die Demo beenden; das Projekt bleibt, wie es ist',
  finished: 'Alle Schritte erledigt',
  none: 'Keine Demo läuft',
  nowhere: 'Der Ort dieses Schritts ist im Projekt nicht zu finden.',
  pointer: (n) => `Demo, Schritt ${n}`,
  move: 'Griff zum Verschieben',
  moveTip: 'Kasten verschieben: ziehen oder Pfeiltasten; Enter oder Doppelklick stellt ihn zurück an seinen Platz',
  nextTip: 'weiter: den Schritt tun, wenn er noch offen ist, dann zum nächsten',
  working: 'Der Schritt wird getan …',
  refused: {
    cannot: (reason) => `„weiter“ kann diesen Schritt nicht tun: ${reason}`,
    laeuft: 'Gerade läuft eine Aktualisierung. Gleich noch einmal „weiter“.',
    missing: 'Der Baustein dieses Schritts fehlt im Projekt.',
    eingefroren: 'Das Ergebnis des Bausteins ist festgehalten: ↻ rechnet ihn nicht neu.',
    keinEingang: 'Es ist nichts geladen, woraus das LV entstehen kann.',
    keinePosition: 'Das LV hat keine Position mit Menge.',
    keinVorschlag: '„Schätzpreise“ hat keinen Vorschlag mit Preis.',
    nochOffen: 'Der Schritt ist noch offen. Tu ihn von Hand.',
  },
};

/** The floating hint (NF8a): its name and its two actions. */
export const HINT_WORDS: HintWords = {
  label: 'Hinweis',
  hide: 'ausblenden',
  hideTip: 'Diesen Hinweis nicht mehr zeigen',
  hideAll: 'alle ausblenden',
  hideAllTip: 'Keine Hinweise mehr zeigen; wieder einschalten: ☰ → Hinweise zeigen',
};

/** The names of keys in the frame's words (`keyLabel` in `keys.ts`): `Control+Shift+Z` is said „Strg+Umschalt+Z“. */
export const KEY_WORDS: Readonly<Record<string, string>> = { Control: 'Strg', Shift: 'Umschalt', Delete: 'Entf', Escape: 'Esc', Alt: 'Alt', Enter: 'Enter' };

/**
 * The commands of the palette (NE17, `commands.ts`): each name is „Gegenstand: Tätigkeit“ in the words of
 * `GLOSSARY.md`; „…“ at the end when the command asks or opens a choice before it acts. `why` are the
 * reasons a command cannot run now, each a few words; `ask` the inputs a command asks for.
 */
export const COMMAND_WORDS = {
  names: {
    'projekt-neu': ['Projekt', 'neu anlegen'],
    'projekt-oeffnen': ['Projekt', 'öffnen …'],
    'projekt-speichern': ['Projekt', 'speichern'],
    'projekt-speichern-unter': ['Projekt', 'speichern unter …'],
    'projekt-eigenschaften': ['Projekt', 'Eigenschaften zeigen'],
    've-waehlen': ['Vergabeeinheit', 'wählen …'],
    've-anlegen': ['Vergabeeinheit', 'neu anlegen …'],
    've-eigenschaften': ['Vergabeeinheit', 'Eigenschaften zeigen'],
    'workflow-hinzufuegen': ['Workflow', 'hinzufügen …'],
    'workflow-leer': ['Workflow', 'leer hinzufügen …'],
    'workflow-aus-datei': ['Workflow', 'aus Datei laden …'],
    'workflow-eigenschaften': ['Workflow', 'Eigenschaften zeigen'],
    'lv-aktualisieren': ['LV', 'erzeugen oder aktualisieren'],
    'lv-ausgeben': ['LV', 'ausgeben …'],
    'lv-rueckgaengig': ['LV', 'rückgängig machen'],
    'lv-wiederholen': ['LV', 'wiederholen'],
    'lv-tabelle': ['LV', 'als Tabelle zeigen'],
    'lv-baum': ['LV', 'als Baum zeigen'],
    'lv-langtext-spalte': ['LV', 'Spalte Langtext zeigen oder ausblenden'],
    'lv-langtexte': ['LV', 'Langtexte auf- oder zuklappen'],
    'lv-stufen': ['LV', 'Gliederungspunkte stufenweise auf- und zuklappen'],
    'lv-filter': ['LV', 'Filter zeigen oder schließen'],
    'lv-suchen': ['LV', 'suchen'],
    'lv-alles-markieren': ['LV', 'alle Positionen markieren'],
    'pruefmarken-hervorheben': ['Prüfmarken', 'hervorheben oder nicht'],
    eingabemodus: ['Eingabemodus', 'beginnen …'],
    'entfallene-entfernen': ['Entfallene Positionen', 'entfernen …'],
    'stand-sichern': ['Stand', 'sichern …'],
    'gliederung-nummerierung': ['Gliederung', 'Ebenen und Nummerierung einstellen'],
    'gliederungspunkt-davor': ['Gliederungspunkt', 'davor einfügen'],
    'gliederungspunkt-danach': ['Gliederungspunkt', 'danach einfügen'],
    'gliederungspunkt-darunter': ['Gliederungspunkt', 'darunter einfügen'],
    'gliederungspunkt-umbenennen': ['Gliederungspunkt', 'umbenennen'],
    'gliederungspunkt-loeschen': ['Gliederungspunkt', 'löschen'],
    'position-zeigen': ['Position', 'zeigen …'],
    'position-neu': ['Position', 'neu einfügen'],
    'position-kopieren': ['Position', 'kopieren'],
    'position-ausschneiden': ['Position', 'ausschneiden'],
    'position-duplizieren': ['Position', 'duplizieren'],
    'position-loeschen': ['Position', 'löschen'],
    'position-fenster': ['Position', 'im Fenster zeigen'],
    'zelle-bearbeiten': ['Zelle', 'bearbeiten'],
    'pruefmarke-setzen': ['Prüfmarke', 'setzen'],
    'text-davor': ['Text', 'davor einfügen'],
    'text-danach': ['Text', 'danach einfügen'],
    'text-anfang': ['Text', 'am Anfang des LV einfügen'],
    'text-neben-gliederungspunkt': ['Text', 'neben dem Gliederungspunkt einfügen'],
    'text-oeffnen': ['Text', 'öffnen'],
    baukasten: ['Baukasten', 'zeigen oder schließen'],
    'baukasten-oben': ['Baukasten', 'oben andocken'],
    'baukasten-unten': ['Baukasten', 'unten andocken'],
    'baukasten-schwebend': ['Baukasten', 'schwebend zeigen'],
    'baukasten-vollbild': ['Baukasten', 'Vollbild'],
    'baustein-einfuegen': ['Baustein', 'hinzufügen …'],
    'fahrplan-oben': ['Fahrplan', 'oben andocken'],
    'fahrplan-unten': ['Fahrplan', 'unten andocken'],
    'fahrplan-schwebend': ['Fahrplan', 'schwebend zeigen'],
    'fahrplan-vollbild': ['Fahrplan', 'Vollbild'],
    'fahrplan-legende': ['Fahrplan', 'Legende zeigen oder schließen'],
    'fahrplan-einpassen': ['Fahrplan', 'einpassen oder nicht'],
    'fahrplan-hoeher': ['Fahrplan', 'eine Ebene höher'],
    'fenster-projekt-browser': ['Fenster Projekt-Browser', 'zeigen'],
    'fenster-workflow': ['Fenster Workflow', 'zeigen'],
    'fenster-dateien': ['Fenster Dateien', 'zeigen'],
    'fenster-offene-punkte': ['Fenster Offene Punkte', 'zeigen'],
    'fenster-fahrplan': ['Fenster Fahrplan', 'zeigen'],
    'fenster-eigenschaften': ['Fenster Eigenschaften', 'zeigen'],
    'fenster-gliederung': ['Fenster Gliederung', 'zeigen'],
    'fenster-verlauf': ['Fenster Verlauf', 'zeigen'],
    'fenster-einstellungen': ['Fenster Einstellungen', 'zeigen'],
    'fenster-ueber': ['Fenster Über LV-Studio', 'zeigen'],
    'fenster-demo': ['Fenster Demo', 'zeigen'],
    'workflow-nach-ablauf': ['Fenster Workflow', 'nach Ablauf sortieren'],
    'workflow-nach-art': ['Fenster Workflow', 'nach Art sortieren'],
    'workflow-nach-zustand': ['Fenster Workflow', 'nach Zustand sortieren'],
    'projekt-browser-ordnung': ['Fenster Projekt-Browser', 'nach VE oder nach AVA ordnen'],
    'ablage-zeigen': ['Ablage', 'zeigen'],
    'ablage-verknuepfen': ['Ablage', 'mit Ordner verknüpfen …'],
    'offene-punkte-tabelle': ['Offene Punkte', 'als Tabelle zeigen'],
    'hinweise-zeigen': ['Hinweise', 'zeigen'],
    'darstellung-hell-dunkel': ['Darstellung', 'hell oder dunkel'],
    vollbild: ['Vollbild', 'ein oder aus'],
    leisten: ['Leisten', 'aus- oder einklappen'],
    dichte: ['Dichte', 'Kompakt oder Komfort'],
    'hinweise-an-aus': ['Hinweise', 'an der Stelle zeigen oder nicht'],
    'eigene-einstellungen': ['Eigene Einstellungen', 'öffnen'],
    'logo-laden': ['Logo', 'eigenes laden …'],
    'logo-standard': ['Logo', 'Standard wiederherstellen'],
    'layout-zuruecksetzen': ['Layout', 'zurücksetzen'],
    'pdf-werkzeug': ['PDF-Werkzeug', 'öffnen'],
    wandler: ['Wandler', 'öffnen'],
    'seite-zurueck': ['Seite', 'zurück'],
    'beispiel-laden': ['Beispiel', 'laden …'],
    'demo-weiter': ['Demo', 'nächster Schritt'],
    'demo-zeigen': ['Demo', 'zeig mir, wo'],
    'demo-beenden': ['Demo', 'beenden'],
  },
  why: {
    noProject: 'kein Projekt offen',
    noVe: 'keine Vergabeeinheit offen',
    noWorkflow: 'kein Workflow offen',
    noLvWorkflow: 'keine LV-Erstellung offen',
    noLv: 'kein LV in der Mitte',
    noRow: 'keine Zeile gewählt',
    notText: 'Zeile ist kein Text',
    noTitles: 'keine Gliederungspunkte',
    onlyTable: 'nur in der Ansicht Tabelle',
    already: 'schon so',
    alreadyOpen: 'schon offen',
    alreadyUp: 'schon eine Ebene höher',
    nothingToUndo: 'nichts rückgängig zu machen',
    nothingToRedo: 'nichts zu wiederholen',
    cellOpen: 'Zelle in Bearbeitung',
    running: 'läuft schon',
    typingRuns: 'läuft schon',
    noGone: 'keine entfallenen',
    noOwnLogo: 'kein eigenes Logo',
    noFolderSupport: 'Browser kann es nicht',
    linked: 'schon verknüpft',
    noFullscreen: 'Browser kann es nicht',
    notInBeta: 'nicht in der Beta',
    noPage: 'keine Seite offen',
    projectOpen: 'nur ohne offenes Projekt',
    noExamples: 'keine Beispiele',
    noDemo: 'keine Demo läuft',
    lastStep: 'letzter Schritt',
    demoWindowClosed: 'Fenster Demo zu',
  },
  ask: {
    format: 'Format (X83, X82, X81, PDF oder CSV)',
    oz: 'OZ der Position',
    standName: 'Name des Stands',
  },
  /** What the actions say themselves. */
  noPosition: (oz: string) => `Keine Position mit der OZ ${oz}.`,
} as const;
