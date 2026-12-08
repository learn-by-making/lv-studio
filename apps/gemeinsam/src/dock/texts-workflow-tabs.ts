/** The tabs and stations of the LV-Erstellung: visible words German, keys English. */
export const TEXTS_WORKFLOW_TABS = {
  tabs: 'Workflows der LV-Erstellung',
  stations: 'Stationen des Workflows',
  tab: (label: string, state: string, open: number) => `Workflow ${label}: ${state}${open > 0 ? `, ${open} offen` : ''}`,
  station: (label: string, state: string, page: boolean) => `${label}: ${state}. ${page ? 'Seite öffnen' : 'Daten ansehen'}`,
  stationState: { erledigt: 'erledigt', offen: 'offen', fehlt: 'fehlt', wartet: 'wartet' } as Record<string, string>,
  add: '+ Workflow',
  addLong: 'Einen Workflow in die LV-Erstellung dieses Gewerks aufnehmen',
  kinds: 'Workflow-Arten',
  palette: 'Aus der Palette',
  planned: 'geplant',
  already: 'schon da',
  close: 'Schließen',
  added: (label: string) => `„${label}“ aufgenommen. Er ist noch mit nichts verbunden.`,
  proposals: 'Verbindungen vorschlagen',
  /** KA3: the inputs of a Workflow on its page, for a planner without the Baukasten. */
  inputs: 'Eingänge',
  inputsTitle: 'Eingänge dieses Workflows',
  inputsSentence:
    'Je Stecker von IN eine Quelle: eine Datei der Ablage oder ein Kabel von einem anderen Workflow. Eine Datei, hier geladen oder gewählt, geht in den ersten Baustein, der ihre Datenart nimmt – wie ein Kabel im Baukasten.',
  inputsNone: 'Noch kein Eingang.',
  inputFromOutside: 'Kabel von einem anderen Workflow',
  proposalsLong: (label: string) => `Was „${label}“ mit den anderen Workflows tauschen kann`,
  noProposals: 'Kein anderer Workflow gibt, was dieser nimmt, oder nimmt, was er gibt — oder alles ist schon verbunden.',
  connect: 'Ausgewählte verbinden',
  connected: (n: number) => (n === 1 ? 'Eine Verbindung angelegt.' : `${n} Verbindungen angelegt.`),
  remove: 'Workflow entfernen',
  removeAsk: (label: string, wires: number) =>
    `„${label}“ mit allen Bausteinen darin entfernen?${wires > 0 ? ` ${wires === 1 ? 'Ein Kabel' : `${wires} Kabel`} zu diesem Workflow ${wires === 1 ? 'geht' : 'gehen'} mit; sie lassen sich wieder ziehen.` : ''}`,
  removeYes: 'Entfernen',
  removeNo: 'Behalten',
  removed: (label: string) => `„${label}“ entfernt.`,
  noStations: 'Dieser Workflow hat noch keine Bausteine. Im Baukasten kommen welche dazu.',
  // The general station view: what a block without a page of its own gave, read only.
  stationReadOnly: 'Nur ansehen: was dieser Baustein im letzten Lauf gegeben hat.',
  stationPort: (name: string, tables: number) => (tables > 1 ? `${name} (${tables} Tabellen)` : name),
  stationNoValue: 'kein Wert',
  stationNoValueSign: '—',
  stationYes: 'ja',
  stationNo: 'nein',
  stationNoRows: 'Die Tabelle hat keine Zeilen.',
  stationMoreRows: (n: number) => `… weitere ${n.toLocaleString('de-DE')} Zeilen, hier nicht gezeigt`,
  // The result files of a station: under their output, or under „Dateien“.
  stationFiles: 'Dateien',
  stationFilesOf: (name: string) => `Dateien an ${name}`,
  stationFileKind: (kind: string) => kind.toUpperCase(),
  stationPreview: 'Vorschau',
  stationPreviewOf: (name: string) => `Vorschau von ${name}`,
  stationDownload: 'Herunterladen',
  stationDownloadOf: (name: string) => `${name} herunterladen`,
  // Only on a workflow without any station: adding one is workflow editing, which is the Baukasten's work.
  openKit: 'Im Baukasten öffnen',
  noLv: 'Diese LV-Erstellung hat noch keinen Workflow. Mit „+ Workflow“ kommt einer dazu.',
  // A part LV (an LVZ that is not the main LV): its LV from the last run, read only.
  partLv: (main: string) => `Teil-LV, nur ansehen – bearbeitet wird das Haupt-LV „${main}“.`,
  partLvNoMain: 'Teil-LV, nur ansehen.',
  toMainLv: 'Zum Haupt-LV',
  partLvNotRun: 'Dieser Baustein hat noch kein LV gegeben. Nach „alle aktualisieren“ steht es hier.',
  partLvRefresh: 'alle aktualisieren',
  // A Workflow node of a retired kind: said once on its page, with the reason.
  kindRetired: (label: string, reason: string) =>
    `⊘ „${label}“ wird nicht mehr angeboten: ${reason} In diesem Projekt bleibt der Workflow und läuft wie bisher.`,
};
