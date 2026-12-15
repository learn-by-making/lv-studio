/**
 * Refresh by hand, „Ergebnis festhalten“ and Prüfpunkte: visible words German, keys English. The keys of holding a
 * result keep their old names (`freeze`, `frozen` …, after `BlockInstance.frozen`); on screen it is „Ergebnis
 * festhalten“, the state „festgehalten“, releasing it „lösen“ (14 Dec 2026, was „einfrieren“ / „eingefroren“).
 * Its sign is the pin (`PinSign`, dock/pin-sign.tsx), never a text sign.
 */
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
  /** Above the main LV once it is current while Bausteine behind it are not: the state, in full in its tooltip. */
  behindLvStale: 'dahinter nicht aktuell',
  behindLvStaleTip: 'Bausteine hinter dem LV sind noch nicht aktuell.',
  createNode: (name: string) => `„${name}“ erzeugen (mit allem davor)`,
  refreshAll: 'alle aktualisieren',
  /** The LV page and „Quellen“: the export question's name; what changed beside „↻ nicht aktuell“. */
  lvStale: 'Das LV ist nicht aktuell.',
  lvChanged: (list: string) => `geändert: ${list}`,
  lvChangedTip: 'Seit der letzten Aktualisierung geändert',
  lvRefreshTitle: 'aktualisieren: das LV und was davor nicht aktuell ist neu rechnen',
  createLv: 'LV erzeugen',
  createLvTitle: 'Das LV aus allem rechnen, was geladen ist',
  /** Why „LV erzeugen“ is grey: missing input, said as missing; the way in its tooltip. */
  createLvNoInput: 'noch nichts geladen',
  createLvNoInputTip: 'Zuerst eine Raumliste, eine Liste oder eine Datei laden.',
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
  /** A Baustein whose result is held („Ergebnis festhalten“ on): the pin's name and the reason ↻ is not offered. */
  frozen: 'Festgehalten: gibt sein Ergebnis unverändert weiter',
  checkpointSign: '◆',
  checkpointOpen: 'Prüfpunkt offen: Ergebnis ansehen und bestätigen',
  checkpointConfirmedSign: '◆✓',
  checkpointConfirmed: 'Prüfpunkt bestätigt',
  unchecked: 'ungeprüft',
  uncheckedTitle: 'Hinter einem offenen Prüfpunkt gerechnet',
  // In the node's window and in „Eigenschaften“: two areas (14 Dec 2026, was one „Aktualisieren und Prüfpunkt“)
  settingsTitle: 'Aktualisieren',
  checkpointTitle: 'Prüfpunkt',
  /**
   * The pin toggle for `BlockInstance.frozen` beside ↻: its name (pressed = festgehalten); the word on it while it
   * is not pressed. Pressed, it shows `frozenWord`.
   */
  freeze: 'Ergebnis festhalten',
  /** The tooltip of „Ergebnis festhalten“: what it does, and how it ends. */
  freezeHint: 'Der Baustein behält sein Ergebnis und gibt es bei jedem Lauf unverändert weiter, bis das Festhalten gelöst wird.',
  /** The tooltip while it is pressed. */
  freezeHintOn: 'Festgehalten: der Baustein gibt sein Ergebnis bei jedem Lauf unverändert weiter. Noch einmal drücken löst das Festhalten.',
  /** Releasing it, where it is an entry of its own (the Baukasten's menu). */
  release: 'Festhalten lösen',
  /** A held Baustein: since when (a state), what it means in its tooltip. */
  frozenSince: (when: string) => `festgehalten am ${when}`,
  frozenSinceTip: 'Änderungen davor kommen hier nicht an.',
  freezeRefused: 'Noch kein Ergebnis zum Festhalten: erst aktualisieren, dann festhalten.',
  freezeLost: (ports: string) => `Festgehalten; nicht festgehalten werden konnte: ${ports}.`,
  checkpoint: 'Prüfpunkt ◆ am Ausgang',
  confirm: 'bestätigen',
  /**
   * The head line of a block's page (NF5a): its accessible name, the Prüfpunkt's state in one word beside
   * its sign, „bestätigen“'s accessible name (in „Eigenschaften“ too), and the word beside the pin.
   */
  headLabel: 'Zustand des Bausteins',
  checkpointOpenWord: 'Prüfpunkt offen',
  checkpointConfirmedWord: 'Prüfpunkt bestätigt',
  confirmCheckpoint: 'Prüfpunkt bestätigen',
  frozenWord: 'festgehalten',
  confirmedBy: (who: string, when: string) => `Bestätigt von ${who} am ${when}.`,
  /** The tooltip of the Prüfpunkt's switch and value. */
  checkpointHint: 'Was dahinter läuft, gilt bis zur Bestätigung als „ungeprüft“; eine Änderung davor öffnet den Prüfpunkt wieder.',
};
