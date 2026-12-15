/** The create dialog of the Baukasten, plain German. */
export const TEXTS_CREATE = {
  open: 'Baustein hinzufügen …',
  attach: 'Baustein an diesen Ausgang hängen …',
  before: 'Baustein davor einfügen …',
  title: 'Baustein hinzufügen',
  titleOf: (n: string) => `An „${n}“ anhängen`,
  titleTo: (n: string) => `Vor „${n}“ setzen`,
  search: 'Suchen in allen Familien',
  /** The search of the window „Baustein einfügen“. */
  searchBlock: 'Baustein suchen',
  all: 'Alle',
  family: (k: string, name: string, n: number) => `${[k, name].filter(Boolean).join(' ')}: ${n} passend`,
  insert: 'einsetzen',
  insertOf: (n: string) => `${n} einsetzen`,
  doesNotFit: (n: string, reason: string) => `${n}: passt hier nicht. ${reason}`,
  /** A block „in Vorbereitung“ (italic and grey): the state at the end of its tooltip, and its accessible name. */
  preparing: 'in Vorbereitung, nicht in der Beta enthalten',
  inPreparationOf:(n: string) => `${n}: in Vorbereitung, nicht in der Beta enthalten`,
  columnHead: (k: string, name: string) => (k ? `${k} · ${name}` : name),
  onlyWithInput: (kinds: string) => `nur Bausteine mit Eingang ${kinds}`,
  onlyWithOutput: (kinds: string) => `nur Bausteine mit Ausgang ${kinds}`,
  /** A block's tooltip: Kürzel, name, what it does (or why it does not fit), what it takes and gives. */
  sentence: (k: string, name: string, what: string, on: string, from: string) =>
    `${k} · ${name} – ${what} · ein: ${on || '—'} · aus: ${from || '—'}`,
  noHit: 'kein Treffer',
  /** The switch of a dialog opened from a port; the visible button in the Baukasten's bar. */
  onlyFitting: 'nur passende zeigen',
  /** The Baukasten's primary button (NF2: „Baustein hinzufügen“, before „Baustein“). */
  add: 'Baustein hinzufügen',
  /** Its tooltip and accessible name: the word on it, so a screen reader and the eye read the same. */
  addLabel: 'Baustein hinzufügen',
  /** The box of the frame: its accessible name, a column of a group of families, the hits of the search. */
  window: 'Baustein einfügen',
  groupCount: (families: string, n: number) => `${families}: ${n} passend`,
  hits: (n: number) => `${n} Treffer · Enter = einfügen`,
  close: 'schließen',
  inserted: (n: string) => `„${n}“ eingesetzt.`,
  kind: { uebersetzer: 'Übersetzer', hauptbaustein: 'Hauptbaustein', ausgabe: 'Ausgabe', ansicht: 'Ansicht', struktur: 'Strukturbaustein' } as Record<string, string>,
};
