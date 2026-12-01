/** The create dialog of the Baukasten (0058), plain German. */
export const TEXTS_CREATE = {
  open: 'Baustein hinzufügen …',
  attach: 'Baustein an diesen Ausgang hängen …',
  attachOn: (n: string) => `Baustein an „${n}“ hängen …`,
  before: 'Baustein davor einfügen …',
  title: 'Baustein hinzufügen',
  titleOf: (n: string) => `An „${n}“ anhängen`,
  titleTo: (n: string) => `Vor „${n}“ setzen`,
  lead: 'Je Familie eine Spalte. Passende Bausteine sind wählbar, die anderen blass mit Grund. Tippen sucht über alle Familien.',
  search: 'Suchen in allen Familien',
  all: 'Alle',
  family: (k: string, name: string, n: number) => `${k} ${name}: ${n} passend`,
  insert: 'einsetzen',
  insertOf: (n: string) => `${n} einsetzen`,
  doesNotFit: (n: string, reason: string) => `${n}: passt hier nicht. ${reason}`,
  /** „In Vorbereitung“: one line above, no reason per block. */
  preparingLine: 'Kursiv und grau: Bausteine in Vorbereitung, nicht in der Beta enthalten.',
  inPreparationOf: (n: string) => `${n}: in Vorbereitung, nicht in der Beta enthalten`,
  columnHead: (k: string, name: string) => `${k} · ${name}`,
  onlyWithInput: (kinds: string) => `nur Bausteine mit Eingang ${kinds}`,
  onlyWithOutput: (kinds: string) => `nur Bausteine mit Ausgang ${kinds}`,
  sentence: (k: string, name: string, what: string, on: string, from: string) =>
    `${k} · ${name} – ${what} · ein: ${on || '—'} · aus: ${from || '—'}`,
  sentenceEmpty: 'Maus oder Pfeiltasten auf einen Baustein: hier steht, was er macht. Esc schließt.',
  noHit: 'Kein Baustein passt zur Suche.',
  /** The switch of a dialog opened from a port; the visible button in the Baukasten's bar. */
  onlyFitting: 'nur passende zeigen',
  add: '+ Baustein',
  /** The fixed tile at the foot of the column WFL; the assistant behind it is not built yet. */
  ownBlock: 'Eigenen Baustein erstellen',
  ownBlockPreparing: 'Eigenen Baustein erstellen: in Vorbereitung, nicht in der Beta enthalten',
  close: 'schließen',
  inserted: (n: string) => `„${n}“ eingesetzt.`,
  kind: { erzeuger: 'Erzeuger', filter: 'Filter', umwandler: 'Umwandler', ausgabe: 'Ausgabe', ansicht: 'Ansicht', ki: 'KI' } as Record<string, string>,
};
