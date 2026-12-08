/** Refresh by hand, frozen blocks and Prüfpunkte: visible words German, keys English. */
export const TEXTS_REFRESH = {
  refreshSign: '↻',
  refreshNode: (name: string) => `„${name}“ aktualisieren (mit allem davor, das nicht aktuell ist)`,
  /** The mark of a Baustein that is not current (was „veraltet“); the sign beside it stays. */
  stale: 'nicht aktuell',
  staleTitle: 'Nicht aktuell: seit dem letzten Lauf hat sich davor etwas geändert. Mit ↻ aktualisieren.',
  /**
   * A workflow whose LV is current while Bausteine behind it inside the workflow are not: on
   * its tab and its node in the graph instead of „nicht aktuell“.
   */
  staleBehind: 'dahinter nicht aktuell',
  staleBehindTitle: 'Das LV dieses Workflows ist aktuell; Bausteine dahinter sind nicht aktuell. Mit ↻ aktualisieren.',
  /** Above the main LV once it is current while Bausteine behind it are not. */
  behindLvStale: 'Bausteine hinter dem LV sind noch nicht aktuell.',
  createNode: (name: string) => `„${name}“ erzeugen (mit allem davor)`,
  refreshAll: 'alle aktualisieren',
  /** The LV page and „Quellen“. */
  lvStale: 'Das LV ist nicht aktuell.',
  lvChanged: (list: string) => `Seit der letzten Aktualisierung geändert: ${list}.`,
  lvRefreshTitle: 'aktualisieren: das LV und was davor nicht aktuell ist neu rechnen',
  createLv: 'LV erzeugen',
  createLvTitle: 'Das LV aus allem rechnen, was geladen ist',
  createLvNoInput: 'Noch nichts geladen: zuerst eine Raumliste, eine Liste oder eine Datei laden.',
  /** Before an export of an LV that is not current: asked once. */
  exportAnyway: 'ausgeben',
  exportCancel: 'abbrechen',
  refreshAllTitle: 'Den ganzen Workflow neu rechnen',
  progress: (done: number, total: number) => `${done} von ${total}`,
  progressTitle: 'Fortschritt der Berechnung',
  /**
   * The word of „update this Baustein now“ (↻ in „Eigenschaften“: accessible name and tooltip; the
   * button shows the sign only). One key, so a shorter word is changed here alone.
   */
  refreshNow: 'aktualisieren',
  frozenSign: '❄',
  /** A frozen Baustein („einfrieren“ on): the mark ❄ and the reason ↻ is not offered. */
  frozen: 'Eingefroren: gibt sein letztes Ergebnis weiter',
  checkpointSign: '◆',
  checkpointOpen: 'Prüfpunkt offen: Ergebnis ansehen und bestätigen',
  checkpointConfirmedSign: '◆✓',
  checkpointConfirmed: 'Prüfpunkt bestätigt',
  unchecked: 'ungeprüft',
  uncheckedTitle: 'Hinter einem offenen Prüfpunkt gerechnet',
  // In the node's window
  settingsTitle: 'Aktualisieren und Prüfpunkt',
  /** The switch for `BlockInstance.frozen`: on = frozen (was „aktualisieren aus“). */
  freeze: 'einfrieren',
  freezeHint: 'Ein: der Baustein behält sein letztes Ergebnis und gibt es weiter, auch wenn alles andere aktualisiert wird.',
  frozenSince: (when: string) => `Gemerkter Stand vom ${when}; Änderungen davor kommen hier nicht an.`,
  freezeRefused: 'Noch kein Stand zum Merken: erst aktualisieren, dann einfrieren.',
  freezeLost: (ports: string) => `Eingefroren; nicht gemerkt werden konnte: ${ports}.`,
  checkpoint: 'Prüfpunkt ◆ am Ausgang',
  /** In „Eigenschaften“ the Prüfpunkt is shown, not set: where it is set. */
  checkpointInKit: 'Wird im Workflow (Baukasten) festgelegt.',
  confirm: 'bestätigen',
  confirmedBy: (who: string, when: string) => `Bestätigt von ${who} am ${when}.`,
  checkpointHint: 'Was dahinter läuft, gilt bis zur Bestätigung als „ungeprüft“; eine Änderung davor öffnet den Prüfpunkt wieder.',
};
