/** The page of „Modell → Liste“ (NE8.2). Visible words German, keys English. */
export const TEXTS_MODEL_LIST = {
  /** What each step chooses: the tooltip of its tab. */
  leads: {
    Zeilen: 'Was eine Zeile der Liste ist: ein Raum, eine Tür oder ein Element einer IFC-Klasse.',
    Spalten: 'Welche Werte des Modells Spalten der Liste werden, mit ihrer Abdeckung.',
  } as Record<string, string>,
  noModel: 'Kein Modell',
  noModelTip: 'An IN eine IFC-Datei laden und mit dem Eingang „Modell“ verbinden.',
  unreadable: (file: string) => `„${file}“ ist kein lesbares IFC-Modell.`,
  file: (name: string) => `Modell „${name}“`,
  rows: 'Zeilen',
  rowKinds: { raeume: 'Räume', tueren: 'Türen', bauteile: 'Bauteile einer IFC-Klasse' } as Record<
    string,
    string
  >,
  klasse: 'IFC-Klasse',
  klasseNone: '– Klasse wählen –',
  klasseOption: (label: string, count: number) => `${label} (${count})`,
  noKlasse: 'keine IFC-Klasse gewählt',
  noKlasseTip: 'Ohne IFC-Klasse geht keine Liste hinaus.',
  roomsFixed: 'feste Spalten',
  roomsFixedTip: 'Räume haben feste Spalten aus dem Modell, jeder Wert mit Herkunft.',
  columns: 'Spalten',
  columnHeads: { tick: 'Spalte', field: 'Wert', group: 'Art', present: 'gefüllt' },
  groups: {
    attribut: 'Attribut',
    kontext: 'Lage',
    eigenschaft: 'Eigenschaft',
    menge: 'Menge',
  } as Record<string, string>,
  present: (n: number, total: number) => `${n} von ${total}`,
  partly: 'nicht bei allen Elementen gefüllt: leere Zellen bleiben leer',
  allColumns: 'alle Werte als Spalten',
  allColumnsTip: 'Ein Haken wählt die Spalten selbst.',
  ownColumns: (n: number) => `${n} ${n === 1 ? 'Spalte' : 'Spalten'} gewählt`,
  backToAll: 'Alle Werte als Spalten',
  globalIdFixed: 'immer dabei',
};
