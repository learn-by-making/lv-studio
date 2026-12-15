const DE = 'de-DE';

/** An ISO day (`2026-10-01`) as „01.10.2026“; anything else as it is. */
function day(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/**
 * The sections „Datei“ and „Versionen“ of a Baustein that reads an input (the code says
 * `stands`, the screen „Versionen“).
 */
const STANDS = {
  fileHead: 'Datei',
  standsHead: 'Versionen',
  /** What a source is, named for the planner. */
  source: (kind: string, file?: string): string => {
    switch (kind) {
      case 'raumliste':
        return 'Raumliste';
      case 'tuerliste':
        return 'Türliste';
      case 'einbauten':
        return 'Einbauten';
      case 'liste':
        return 'Liste';
      case 'mengenfaecher':
        return 'Bauteilliste';
      case 'ifc':
        return 'IFC-Modell';
      default:
        return file !== undefined ? `Datei „${file}“` : 'Datei des Bausteins';
    }
  },
  /** A fact the version does not have. */
  notRecorded: 'nicht erfasst',
  fileName: 'Dateiname',
  loadedAt: 'Geladen am',
  contentDate: 'Inhalt vom',
  contentDateField: 'Datum des Inhalts',
  size: 'Größe',
  checksum: 'Datei-ID',
  checksumFull: (hex: string) => `Datei-ID (SHA-256): ${hex}`,
  checksumShort: (hex: string) => (hex.length > 12 ? `${hex.slice(0, 12)}…` : hex),
  bytes: (n: number) =>
    n < 1024
      ? `${n.toLocaleString(DE)} Byte`
      : n < 1024 * 1024
        ? `${(n / 1024).toLocaleString(DE, { maximumFractionDigits: 1 })} KB`
        : `${(n / 1024 / 1024).toLocaleString(DE, { maximumFractionDigits: 1 })} MB`,
  /** A load time (ISO) as day and time, de-DE. */
  time: (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.toLocaleDateString(DE, { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${d.toLocaleTimeString(DE, { hour: '2-digit', minute: '2-digit' })}`;
  },
  day,
  olderActive: '⚠ ältere Version aktiv',
  /** No version recorded for data loaded before versions were kept: the state, why in its tooltip. */
  noStandYet: 'keine Version erfasst',
  noStandYetTip: 'Die Daten wurden geladen, bevor LV-Studio Versionen führte. Der nächste Ladevorgang legt die erste an.',
  nothingLoaded: 'Noch nichts geladen.',
  noEarlier: 'keine früheren Versionen',
  standName: (n: number) => `Version ${n}`,
  current: 'aktuell',
  loaded: (when: string) => `geladen ${when}`,
  /** In a row of „Versionen“: its file name, only where it differs from the current file's. */
  fileNameMissing: 'Dateiname nicht erfasst',
  contentOf: (when: string) => `Inhalt vom ${when}`,
  stored: 'Inhalt gespeichert',
  notStored: 'Inhalt nicht gespeichert',
  compare: 'Mit aktueller Version vergleichen',
  compareLabel: (n: number) => `Version ${n} mit der aktuellen Version vergleichen`,
  /** A comparison that cannot be made: the state, why in its tooltip. */
  noCompare: 'kein Vergleich',
  noCompareTip: 'Der Inhalt dieser Version ist nicht gespeichert.',
  noCompareCurrentTip: 'Der Inhalt der aktuellen Version ist nicht gespeichert.',
  goBack: 'Zu dieser Version zurückgehen',
  goBackLabel: (n: number) => `Version ${n}`,
  goBackQuestion:
    'Wirklich zurückgehen? Nur die Bausteine, die diese Datei lesen, lesen sie neu; was dahinter liegt, ist „nicht aktuell“, bis es aktualisiert wird. Werte von Hand bleiben.',
  removeSign: '✕',
  removeLabel: (n: number) => `Version ${n} entfernen`,
  removeQuestion: 'Wirklich entfernen?',
  // The comparison
  compareHead: 'Vergleich',
  compared: (older: string, newer: string) => `Verglichen: ${older} mit ${newer}`,
  keyColumn: 'Schlüsselspalte',
  noKey: 'keine (nur neu und entfallen)',
  /** A comparison without a key column: the state, what it means in its tooltip. */
  withoutKey: 'nur neu und entfallen',
  withoutKeyTip: 'Ohne Schlüsselspalte ist eine Zeile entweder gleich geblieben oder nicht.',
  keyMissing: (columns: string, where: string) => `Schlüsselspalte ${columns} fehlt in der ${where}: nur neu und entfallen`,
  /** One version named in the comparison: number, mark, file name (only where it differs from the current one's), loading time. */
  described: (name: string, mark: string | null, file: string | null, loaded: string) =>
    `${name} (${[mark, file, `geladen ${loaded}`].filter((x): x is string => !!x).join(', ')})`,
  olderStand: 'älteren Version',
  currentStand: 'aktuellen Version',
  countAdded: 'neu',
  countRemoved: 'entfallen',
  countChanged: 'geändert',
  countUnchanged: 'unverändert',
  count: (word: string, n: number) => `${n.toLocaleString(DE)} ${word}`,
  columnsAdded: (names: string) => `Neue Spalten: ${names}`,
  columnsRemoved: (names: string) => `Entfallene Spalten: ${names}`,
  quoted: (s: string) => `„${s}“`,
  noDifferences: 'Keine Unterschiede',
  changedHead: 'Geändert',
  addedHead: 'Neu',
  removedHead: 'Entfallen',
  unkeyedHead: 'Nicht über den Schlüssel zuzuordnen',
  before: 'vorher',
  after: 'jetzt',
  empty: 'leer',
  emptyRow: 'leere Zeile',
  reason: { 'missing-key': 'Schlüssel fehlt', 'duplicate-key': 'Schlüssel kommt mehrfach vor' } as Record<string, string>,
  side: { before: 'vorher', after: 'jetzt' } as Record<string, string>,
  more: (n: number) => `… und ${n.toLocaleString(DE)} weitere`,
};

/** The window „Eigenschaften“: visible words German, keys English. */
export const TEXTS_PROPERTIES = {
  title: 'Eigenschaften',
  /** The bar docked in the Baukasten, and its switch in the Baukasten's bar. */
  kitSide: 'Eigenschaften im Baukasten',
  kitSideSwitch: 'Eigenschaften',
  kitSideNothing: 'kein Baustein gewählt',
  /** Nothing chosen: the state, what comes here in its tooltip. */
  nothing: 'nichts gewählt',
  nothingTip: 'Eine Zeile im LV oder ein Baustein, angeklickt, zeigt hier seine Eigenschaften.',
  noPosition: 'nicht im offenen LV',
  // A Baustein
  block: 'Baustein',
  state: 'Zustand',
  unknownBlock: 'nicht im offenen Workflow gefunden',
  /** A block not on the level the Baukasten stands on: the state, why and the way in its tooltip. */
  notReachable: 'nicht im offenen Workflow',
  notReachableTip: 'Die Einstellungen dieses Bausteins lassen sich hier nicht ändern: er liegt nicht im offenen Workflow. Über „Zum Baustein“ stehen sie hier.',
  toStation: 'Zum Baustein',
  settings: 'Einstellungen',
  /** The signs of a Baustein (veraltet, geprüft, festgehalten …); „Status“ on screen. */
  signs: 'Status',
  handEdited: 'Von Hand bearbeitet',
  refresh: 'Nicht aktuell',
  changed: 'Seit dem Lauf geändert',
  yes: 'ja',
  no: 'nein',
  /** A value nobody can know yet: shown as missing, never as 0 or „nein“. */
  missing: 'nicht bekannt',
  missingSign: '—',
  handEditedCount: (n: number) => (n === 1 ? '1 Wert' : `${n.toLocaleString('de-DE')} Werte`),
  neighbours: 'Verbindungen',
  receivesFrom: 'bekommt von',
  givesTo: 'gibt an',
  noNeighbour: 'keinem',
  toNeighbour: (name: string) => `Zum Baustein ${name}`,
  files: 'Ergebnisdateien',
  noFiles: 'keine',
  noFilesTip: 'Im letzten Lauf keine Ergebnisdateien.',
  stateHead: 'Zustand und Meldungen',
  help: 'Was der Baustein macht',
  // A setting group locked in the Baukasten is shown here read only, with sign and word.
  lockedSign: '🔒',
  locked: 'gesperrt',
  lockedLabel: (group: string) => `${group} gesperrt`,
  // The file a Baustein reads and its versions („Versionen“).
  stands: STANDS,
};
