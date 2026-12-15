/**
 * The node in the Baukasten graph: its state sign, its parameter window and
 * the shared graph. Plain German; Reiter lowers the words, the sentences keep their case.
 */
import type { SettingKey } from '@lv-studio/workflow';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const TEXTS_NODE = {
  /** One word per state: the sign is never alone (UI rule). Six states. */
  tier: {
    fehler: 'fehlt',
    veraltet: 'nicht aktuell',
    warnung: 'prüfen',
    wartet: 'wartet',
    gut: 'fertig',
    offen: 'offen',
    geplant: 'geplant',
  } as Record<string, string>,
  openSurface: 'Oberfläche öffnen',
  openSurfaceTitle: (name: string) => `${name}: die Oberfläche öffnen (auch mit Doppelklick auf den Knoten; mit Umschalt im eigenen Fenster)`,
  noSurface: (name: string) => `„${name}“ hat noch keine eigene Oberfläche: seine Einstellungen stehen im Fenster des Knotens.`,
  /** A page opened from the Baukasten in a window of its own. */
  pageWindowTitle: (name: string) => `Seite · ${name}`,
  noPageWindow: (name: string) => `Die Seite von „${name}“ öffnet nur im Hauptfenster.`,
  /** The switch beside „Dateien am Knoten“ and the quiet word under the graph while it is on (what it means in its tooltip). */
  lockSwitch: 'Graph gesperrt',
  lockedNote: 'Graph gesperrt',
  lockedTip: 'Bausteine lassen sich nicht verschieben oder verbinden.',
  /** The plugs of IN and OUT. */
  plugFree: 'frei',
  plugs: 'Stecker',
  plugCount: 'Stecker',
  plugAdd: '+ Stecker',
  plugRemove: 'entfernen',
  plugName: (n: number) => `Name von Stecker ${n}`,
  plugInUse: 'Kabel',
  /** KA3: a plug of IN that reads a file of the Ablage. */
  plugFile: (name: string) => `Datei „${name}“`,
  plugFileLoad: 'Datei laden …',
  plugFileLoadTip: 'Eine Datei laden: sie kommt in die Ablage und auf einen eigenen Stecker. IN liest xlsx, CSV, IFC, GAEB, PDF, bauablauf-plan/1 und lvstudio-positionen/1.',
  plugFileChoose: (n: number) => `Datei aus der Ablage für Stecker ${n}`,
  plugFileNone: 'keine Datei',
  /** The two groups of that choice (NF5a): the files loaded at this IN, then the rest of the Ablage. */
  plugFilesHere: 'über diesen IN geladen',
  plugFilesOther: 'weitere Dateien der Ablage',
  /**
   * NE14: the Rolle of a plug of IN, on screen „Verwendung“ (14.12.2026; the values are the engine's
   * `PLUG_ROLE_NAME`; „Standard“ is `PLUG_ROLE_NONE`): the field's name, its empty choice, its label, and the line at
   * the plug in the Baukasten.
   */
  plugRole: 'Verwendung',
  plugRoleNone: 'Standard',
  plugRoleChoose: (n: number) => `Verwendung von Stecker ${n}`,
  plugRoleTip: 'Nur nötig, wenn ein Baustein mehrere LVs bekommt: Preisspiegel, Preise lesen, Übernehmen, LV-Vergleich. Sonst bleibt es bei Standard.',
  plugRoleSet: (n: number, role: string | null) => `Stecker ${n}: Verwendung ${role ?? 'Standard'}`,
  plugRoleLine: (plug: string, role: string) => `${plug}: ${role}`,
  plugRolesLabel: (name: string) => `${name}: Verwendung der Stecker`,
  plugFileRelease: 'Datei lösen',
  /** A file a block reads from IN, in its „Datei“ group. */
  viaIn: 'über IN aus der Ablage',
  /** The sign beside the word. */
  sign: { fehler: '⊗', veraltet: '↻', warnung: '!', wartet: '◌', offen: '○', gut: '✓' } as Record<string, string>,
  signLabel: (name: string, tier: string, reason: string) => `${name}: ${tier}${reason ? `. ${reason}` : ''}. Zustand öffnen`,
  /** Why a block cannot run, as a short phrase (the state's reason). */
  inputMissing: 'Eingang nicht verbunden',
  warning: {
    befunde: (n: number) => plural(n, 'Befund', 'Befunde'),
    konflikt: (n: number) => plural(n, 'Konflikt', 'Konflikte'),
    pruefen: (n: number) => `${plural(n, 'Hinweis', 'Hinweise')} zu prüfen`,
    nichtGeprueft: (n: number) => `${plural(n, 'Prüfung', 'Prüfungen')} nicht angewandt (Schwelle leer)`,
    teilweise: (n: number) => `${plural(n, 'Baustein', 'Bausteine')} darin offen`,
    vorgelagert: (_n: number) => 'wartet auf einen Baustein davor',
    geaendert: (_n: number) => 'nicht aktuell: mit ↻ aktualisieren',
    checkpoint: (_n: number) => 'Prüfpunkt: Ergebnis ansehen und bestätigen',
    quelleGeaendert: (_n: number) => 'Quelle geändert: Text von Hand ansehen und wählen',
    workflowImWorkflow: (_n: number) => 'Workflow in einem Workflow: ein Workflow enthält keine Workflows',
  } as Record<string, (n: number) => string>,

  window: (name: string) => `Parameter: ${name}`,
  einstellungen: 'Einstellungen',
  allgemein: 'Allgemein',
  help: 'Was der Baustein macht',
  helpSign: '?',
  info: 'Zustand',
  infoSign: 'i',
  close: 'schließen',
  closeSign: '×',

  // Einstellungen
  files: 'Dateien',
  loadFile: (kind: string) => `Datei laden (${kind})`,
  fileLoaded: (name: string) => `${name} geladen.`,
  noFile: 'keine Datei',
  openPage: 'Seite öffnen',
  /** The property „Gewerk“ of a block that calculates by one (NE16.10). */
  gewerk: 'Gewerk',
  gewerkAll: 'alle Gewerke',
  gewerkTip: 'Nach welchem Gewerk der Baustein rechnet: mit einem Gewerk entstehen nur dessen Positionen, ohne die aller Gewerke.',
  /** A block without settings at the node: the state, where its values are in the tooltip. */
  noSettings: 'keine Einstellungen am Knoten',
  noSettingsTip: 'Der Baustein arbeitet mit dem, was über seine Eingänge kommt.',
  onPageTip: 'Die Werte dieses Bausteins stehen auf seiner Seite.',
  noAtNodeTip: 'Seine Werte stehen auf seiner Seite im Workflow.',
  /** The tick that locks a setting group in the window „Eigenschaften“. */
  lockToggle: (group: string) => `${group}: sperren`,
  /**
   * The setting groups by `SettingKey` (packages/workflow, setting-lock.ts). `refresh` has no lock tick since
   * 14 Dec 2026 („Ergebnis festhalten“ and the Prüfpunkt act in every view): the key stays, so a lock kept in
   * a file is read as it came; its word is only for such a lock.
   */
  settingGroup: { name: 'Name', files: 'Dateien', resultFormats: 'Ergebnisformat', refresh: 'Ergebnis festhalten' } satisfies Record<SettingKey, string>,

  // Allgemein
  name: 'Name',
  block: 'Baustein',
  family: 'Familie',
  inputs: 'Eingänge',
  outputs: 'Ausgänge',
  no: 'keine',
  /** One word for one thing (14 Dec 2026): as the Baukasten's menu and the Workflow tab's question say it. */
  remove: 'Löschen',

  // ?
  /** A planned block says plainly that it cannot run (a state); what it can do in the tooltip. */
  plannedSentence: 'noch nicht gebaut, läuft nicht',
  plannedTip: 'Er kann geplant und verbunden werden.',
  replacedBy: (n: string) => `Ersetzt durch „${n}“.`,
  // A retired block: a sign and the word, never colour alone; the reason is the catalogue's.
  retiredSign: '⊘',
  retiredWord: 'nicht mehr angeboten',
  /** The tooltip of ⊘ „nicht mehr angeboten“: the catalogue's reason, and that it stays and runs here. */
  retired: (reason: string) => `Wird nicht mehr angeboten: ${reason} In diesem Projekt bleibt der Baustein und läuft wie bisher.`,

  // i
  state: 'Zustand',
  results: 'Ergebnisse',
  noResults: 'keine',
  error: 'Fehler',
  warnings: 'Warnungen',
  result: (port: string, n: number) => `${port}: ${n.toLocaleString('de-DE')}`,
  andFurther: (n: number) => `und ${n} weitere`,
  /** What a reading block wrote about its file (Excel → Tabelle, LV lesen). */
  report: 'Bericht',
  /** The sheet of an Excel file with more than one (block config `blatt`). */
  sheet: 'Blatt',
  sheetUnread: 'Blätter nicht lesbar',
  sheetUnreadTip: 'Die Blätter der Datei ließen sich nicht lesen; der Baustein nimmt das erste mit Zeilen.',

  // the shared graph
  graph: 'Graph',
  area: 'Baukasten-Fläche: Tab oder Klick aufs Mausrad öffnet „Baustein hinzufügen“',
  input: (port: string, name: string) => `Eingang ${port} von ${name}`,
  output: (port: string, name: string) => `Ausgang ${port} von ${name}`,
  wire: (from: string, to: string, port: string) => `${from} → ${to} (${port})`,
  detach: 'Verbindung lösen',
  /** A wire let go between two free plugs: the hint where it was let go. */
  bothFree: 'Beide Enden sind freie Stecker: erst eines mit einem Baustein verbinden, dann hat es eine Art.',
  connected: (a: string, b: string) => `${a} → ${b} verbunden.`,
  ready: (name: string) => `${name}: Ausgang gewählt`,
  readyOn: (name: string, port: string) => `${name}: Eingang ${port} gewählt`,
  /** An empty level: the state; how a block comes in is the tooltip. */
  empty: 'noch kein Baustein',
  emptyTip: 'Ein Klick aufs Mausrad über der Fläche, Tab oder „Baustein hinzufügen“ setzt einen ein.',
  balance: (error: number, warning: number) => `${plural(error, 'Knoten', 'Knoten')} mit Fehler · ${warning} zu prüfen`,
};
