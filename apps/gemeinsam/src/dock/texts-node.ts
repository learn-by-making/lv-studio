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
  /** An Arbeitsbaustein: a person works here, not only confirms. */
  workBlock: 'Arbeitsbaustein: hier wird von Hand gearbeitet',
  /** ▢, as in the Fahrplan. */
  workSign: '▢',
  /** The title bar of an Arbeitsbaustein: the word, and the button to its surface. */
  workBar: 'Arbeitsbaustein',
  openSurface: 'Oberfläche öffnen',
  openSurfaceTitle: (name: string) => `${name}: die Oberfläche öffnen (auch mit Doppelklick auf den Knoten; mit Umschalt im eigenen Fenster)`,
  noSurface: (name: string) => `„${name}“ hat noch keine eigene Oberfläche: seine Einstellungen stehen im Fenster des Knotens.`,
  /** A page opened from the Baukasten in a window of its own. */
  pageWindowTitle: (name: string) => `Seite · ${name}`,
  noPageWindow: (name: string) => `Die Seite von „${name}“ öffnet nur im Hauptfenster.`,
  /** The switch beside „Dateien am Knoten“ and the quiet line under the graph while it is on. */
  lockSwitch: 'Graph gesperrt',
  lockedNote: 'Graph gesperrt – Bausteine lassen sich nicht verschieben oder verbinden',
  /** The plugs of IN and OUT. */
  plugFree: 'frei',
  plugFreeHint: 'Freier Stecker: ein Kabel daraufziehen – er übernimmt die Datenart und heißt wie sie.',
  plugs: 'Stecker',
  plugCount: 'Stecker',
  plugAdd: '+ Stecker',
  plugRemove: 'entfernen',
  plugName: (n: number) => `Name von Stecker ${n}`,
  plugSentence: (output: boolean) =>
    output
      ? 'Was hier ankommt, gibt der Workflow-Knoten außen weiter – je Stecker ein Ausgang, mit demselben Namen. Ein freier Stecker übernimmt die Datenart vom ersten Kabel und heißt wie sie.'
      : 'IN ist der Ort, an dem Dateien geladen werden. Je Stecker eine Quelle: eine Datei der Ablage oder, außen am Workflow-Knoten, ein Kabel. Die Datei bestimmt die Datenart.',
  plugInUse: 'Kabel',
  /** KA3: a plug of IN that reads a file of the Ablage. */
  plugFile: (name: string) => `Datei „${name}“`,
  plugFileLoad: 'Datei laden …',
  plugFileLoadTip: 'Eine Datei laden: sie kommt in die Ablage und auf einen eigenen Stecker. IN liest xlsx, CSV, IFC, GAEB, PDF, bauablauf-plan/1 und lvstudio-positionen/1.',
  plugFileChoose: (n: number) => `Datei aus der Ablage für Stecker ${n}`,
  plugFileNone: 'keine Datei',
  plugFileRelease: 'Datei lösen',
  /** A file a block reads from IN, in its „Datei“ group. */
  viaIn: 'über IN aus der Ablage',
  /** The sign beside the word. */
  sign: { fehler: '⊗', veraltet: '↻', warnung: '!', wartet: '◌', offen: '○', gut: '✓' } as Record<string, string>,
  signLabel: (name: string, tier: string, reason: string) => `${name}: ${tier}${reason ? `. ${reason}` : ''}. Zustand öffnen`,
  inputMissing: 'Ein Eingang ist nicht verbunden, der Baustein kann so nicht laufen.',
  warning: {
    befunde: (n: number) => plural(n, 'Befund', 'Befunde'),
    konflikt: (n: number) => plural(n, 'Konflikt', 'Konflikte'),
    pruefen: (n: number) => `${plural(n, 'Hinweis', 'Hinweise')} zu prüfen`,
    nichtGeprueft: (n: number) => `${plural(n, 'Prüfung', 'Prüfungen')} nicht angewandt (Schwelle leer)`,
    teilweise: (n: number) => `${plural(n, 'Baustein', 'Bausteine')} darin offen`,
    vorgelagert: (_n: number) => 'wartet auf einen Baustein davor',
    geaendert: (_n: number) => 'nicht aktuell: mit ↻ aktualisieren',
    checkpoint: (_n: number) => 'Prüfpunkt: Ergebnis ansehen und bestätigen',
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
  noFile: 'Noch keine Datei geladen.',
  openPage: 'Seite öffnen',
  pageSentence: 'Die Werte dieses Bausteins stehen auf seiner Seite.',
  noSettings: 'Dieser Baustein hat keine eigenen Einstellungen am Knoten. Er arbeitet mit dem, was über seine Eingänge kommt.',
  noAtNode: 'Am Knoten hat dieser Baustein keine Einstellungen; seine Werte stehen auf seiner Seite im Workflow.',
  /** The tick that locks a setting group in the window „Eigenschaften“. */
  lockToggle: (group: string) => `${group}: sperren`,
  /**
   * The setting groups by `SettingKey` (packages/workflow, setting-lock.ts). `refresh` locks only
   * „einfrieren“, because the Prüfpunkt is set in the Baukasten alone; the key stays `refresh`.
   */
  settingGroup: { name: 'Name', files: 'Dateien', resultFormats: 'Ergebnisformat', refresh: 'einfrieren' } satisfies Record<SettingKey, string>,

  // Allgemein
  name: 'Name',
  block: 'Baustein',
  family: 'Familie',
  inputs: 'Eingänge',
  outputs: 'Ausgänge',
  no: 'keine',
  remove: 'Aus dem Workflow nehmen',
  into: 'Hineingehen',

  // ?
  plannedSentence: 'Noch nicht gebaut: er kann geplant und verbunden werden und läuft nicht.',
  replacedBy: (n: string) => `Ersetzt durch „${n}“.`,
  // A retired block: a sign and the word, never colour alone; the reason is the catalogue's.
  retiredSign: '⊘',
  retiredWord: 'nicht mehr angeboten',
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
  sheetUnread: 'Die Blätter der Datei ließen sich nicht lesen; der Baustein nimmt das erste mit Zeilen.',

  // the shared graph
  graph: 'Graph',
  area: 'Baukasten-Fläche: Tab oder Klick aufs Mausrad öffnet „Baustein hinzufügen“',
  hint: 'Klick auf einen Knoten öffnet seine Parameter. Vom Ausgang zum Eingang ziehen verbindet, ins Leere ziehen schlägt Bausteine vor. Tab oder Klick aufs Mausrad: Baustein hinzufügen.',
  input: (port: string, name: string) => `Eingang ${port} von ${name}`,
  output: (port: string, name: string) => `Ausgang ${port} von ${name}`,
  wire: (from: string, to: string, port: string) => `${from} → ${to} (${port})`,
  detach: 'Verbindung lösen',
  connected: (a: string, b: string) => `${a} → ${b} verbunden.`,
  ready: (name: string) => `${name}: Ausgang gewählt. Jetzt einen Eingang anklicken.`,
  readyOn: (name: string, port: string) => `${name}: Eingang ${port} gewählt. Jetzt einen Ausgang anklicken.`,
  empty: 'Noch kein Baustein im Workflow. Ein Klick auf die Fläche, Tab oder die Übersicht unten setzt einen ein.',
  balance: (error: number, warning: number) => `${plural(error, 'Knoten', 'Knoten')} mit Fehler · ${warning} zu prüfen`,
};
