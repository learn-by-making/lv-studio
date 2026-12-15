/** The page of a block by the one rule (NE7): what comes in, what goes out. Visible words German, keys English. */
export const TEXTS_BLOCK_FLOW = {
  /** The two halves' headings. */
  arrived: 'Was ankommt',
  out: 'Was hinausgeht',
  /** A block without inputs: the state, what it means in the tooltip. */
  noInputs: 'kein Eingang',
  noInputsTip: 'Der Baustein liest, was an ihm eingestellt oder geladen ist.',
  /** A block without outputs (an Ausgabe or an Ansicht): the state, what it means in the tooltip. */
  noOutputs: 'kein Ausgang',
  noOutputsTip: 'Der Baustein gibt nichts an einen Baustein weiter.',
  /** An input's state, said in words: missing is never zero. */
  inputState: {
    'kein-kabel': 'nicht verbunden',
    'kein-lauf': 'verbunden, noch kein Lauf',
    leer: 'im letzten Lauf nichts angekommen',
  } as Record<string, string>,
  /** One thing that arrived. */
  item: {
    liste: (name: string | null, rows: number | null) =>
      `Liste${name ? ` „${name}“` : ''}${rows === null ? '' : ` · ${rows} ${rows === 1 ? 'Zeile' : 'Zeilen'}`}`,
    positionen: (n: number | null) =>
      n === null ? 'Positionen' : `${n} ${n === 1 ? 'Position' : 'Positionen'}`,
    lv: (name: string | null, n: number | null) =>
      `LV${name ? ` „${name}“` : ''}${n === null ? '' : ` · ${n} ${n === 1 ? 'Position' : 'Positionen'}`}`,
    befunde: (n: number | null) =>
      n === null
        ? 'Befunde'
        : n === 0
          ? 'Prüfung ohne Befund'
          : `${n} ${n === 1 ? 'Befund' : 'Befunde'}`,
    text: (name: string | null) => (name ? `Text „${name}“` : 'Text'),
    ablage: (name: string | null) => `Datei${name ? ` „${name}“` : ''} aus der Ablage`,
    /** NE14: the Rolle of the plug of IN it came from, after the item. */
    role: (role: string) => ` · Verwendung ${role}`,
    datei: (name: string | null) => `Datei${name ? ` „${name}“` : ''}`,
    tabelle: (name: string | null, rows: number | null) =>
      `${name ? `„${name}“` : 'Werte'}${rows === null ? '' : ` · ${rows} ${rows === 1 ? 'Zeile' : 'Zeilen'}`}`,
  },
  /** An output that has no values, said in words: never an empty table or a zero in its place. */
  outState: {
    'kein-lauf': 'noch kein Lauf',
    'nicht-gelaufen': (reason: string | undefined) =>
      `Im letzten Lauf nicht gelaufen${reason ? `: ${reason}` : '.'}`,
    'eingang-fehlt': 'fehlt',
    leer: (name: string) => `nichts am Ausgang „${name}“`,
  },
  /** What a state of an output means, in its tooltip. */
  outStateTip: {
    'kein-lauf': 'Hier steht, was der Baustein weitergibt, sobald er gelaufen ist.',
    'eingang-fehlt': 'An keinem Eingang ist etwas angekommen, deshalb geht nichts hinaus.',
    leer: 'Der Baustein ist gelaufen, gibt an diesem Ausgang aber nichts weiter.',
  },
  /** The columns of proposals with their source. */
  proposalColumns: {
    title: 'Gliederungspunkt',
    short: 'Kurztext',
    quantity: 'Menge',
    unit: 'Einheit',
    source: 'Herkunft',
  },
  proposalCount: (n: number) => `${n} ${n === 1 ? 'Position' : 'Positionen'}`,
  /** A proposal's source: its calculation path and the rows it rests on. */
  source: (formula: string, rows: number) =>
    [formula, rows > 0 ? `aus ${rows} ${rows === 1 ? 'Zeile' : 'Zeilen'}` : '']
      .filter((s) => s !== '')
      .join(' · '),
  addOn: 'Zulage',
  /** A value without one: the word beside the dash. */
  missing: 'fehlt',
  missingSign: '–',
  yes: 'ja',
  no: 'nein',
  moreRows: (n: number) => `… und ${n} weitere Zeilen`,
  noRows: 'keine Zeilen',
  /** Findings as a list: the severity in a word, never colour alone. */
  severity: { hinweis: 'Hinweis', auffaellig: 'auffällig', fehler: 'Fehler' } as Record<
    string,
    string
  >,
  findingCount: (n: number) =>
    n === 0 ? 'Geprüft: kein Befund.' : `${n} ${n === 1 ? 'Befund' : 'Befunde'}`,
  at: (oz: string) => `OZ ${oz}`,
  files: 'Dateien',
  /** The general page of a block without a page of its own: nothing to decide here (a state). */
  nothingToChoose: 'nichts zu entscheiden',
  /** The one step of a block whose definition names none. */
  oneStep: 'Übersicht',
};
