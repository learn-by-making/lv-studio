/** The Stände of an LV (NE9, decision 0071): visible words German, keys English. */
export const TEXTS_LV_STANDS = {
  /** How a Stand arose. */
  origin: { 'von-hand': 'von Hand', 'lv-ausgeben': 'LV ausgeben' } as Record<string, string>,
  /** In the bar of the LV (NF5f): what changed since the last Stand (as the column „Seit Stand“); its name, moment and origin in the tooltip. */
  since: 'seit Stand:',
  against: (name: string, when: string, origin: string) =>
    `Gegen Stand „${name}“ (${when}, ${origin}):`,
  unchanged: 'unverändert',
  counts: (neu: number, changed: number, gone: number) =>
    [
      neu > 0 ? `${neu} neu` : '',
      changed > 0 ? `${changed} geändert` : '',
      gone > 0 ? `${gone} nicht mehr im LV` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  goneTitle: (list: string) => `Nicht mehr im LV: ${list}`,
  save: 'Stand sichern',
  saveTitle:
    'Das LV, wie es jetzt ist, als Stand sichern: mit einem Namen, später nicht mehr änderbar',
  nameLabel: 'Name des Stands',
  namePlaceholder: 'z. B. Vor der Besprechung',
  saveNow: 'Sichern',
  cancel: 'Abbrechen',
  list: (n: number) => `Stände (${n})`,
  listTitle: 'Die Stände dieses LV: ansehen oder zwei vergleichen',
  /** The list of Stände: its accessible name (no visible heading, NF8b). */
  listHead: 'Stände des LV',
  columns: {
    name: 'Name',
    when: 'Zeitpunkt',
    origin: 'Entstanden',
    file: 'Datei',
    look: '',
    pick: 'Vergleichen',
  },
  look: 'ansehen',
  lookLabel: (name: string) => `Stand „${name}“ ansehen`,
  pick: (name: string) => `Stand „${name}“ zum Vergleich wählen`,
  compare: 'Vergleichen',
  /** Looking at one Stand. */
  viewHead: (name: string, when: string, origin: string) =>
    `Stand „${name}“ vom ${when} · ${origin}`,
  /** A Stand looked at or two compared: read only, in a word; what a Stand is in its tooltip. */
  viewNote: 'nur ansehen',
  viewNoteTip: 'Ein Stand ist das LV, wie es damals war; er wird nie geändert.',
  back: 'Zurück zum LV',
  /** Comparing two. */
  compareHead: (a: string, aWhen: string, b: string, bWhen: string) =>
    `Stand „${a}“ (${aWhen}) gegen Stand „${b}“ (${bWhen})`,
  compareCounts: (
    changed: number,
    onlyB: number,
    onlyA: number,
    same: number,
    a: string,
    b: string,
  ) => `${changed} geändert · ${onlyB} nur in „${b}“ · ${onlyA} nur in „${a}“ · ${same} gleich`,
  compareNone: 'keine Unterschiede',
  compareColumns: { oz: 'OZ', short: 'Kurztext', difference: 'Unterschied' },
  notInStand: 'nicht im Stand',
  value: (quantity: string, unit: string, price: string) =>
    `${quantity} ${unit} · EP ${price}`.trim(),
  noQuantity: 'ohne Menge',
  noPrice: 'ohne',
  /** The column of the LV grid. */
  markNew: 'neu',
  markNewTitle: (name: string) => `Nicht im Stand „${name}“: neu seit diesem Stand`,
  markChanged: (what: string) => `geändert: ${what}`,
  markChangedTitle: (name: string, what: string) => `Seit Stand „${name}“ geändert: ${what}`,
};
