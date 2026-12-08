/**
 * The Baukasten-Übersicht, knapp like TouchDesigner's OP-Create dialog:
 * search, a tab per family, names only, one line below. Plain German; no long texts here — the
 * full description stays where the block is opened.
 */
export const TEXTS_OVERVIEW = {
  title: 'Baukasten-Übersicht',
  search: 'Suchen',
  placeholder: 'Name, Kürzel oder Stichwort',
  families: 'Familien',
  grid: 'Bausteine',
  ownTab: 'eigene',
  family: (k: string, name: string, n: number) => `${[k, name].filter(Boolean).join(' ')}: ${n} ${n === 1 ? 'Baustein' : 'Bausteine'}`,
  ownFamily: (n: number) => `eigene Bausteine: ${n}`,
  hit: (n: number) => `${n} Treffer in allen Familien`,
  empty: 'noch kein Baustein',
  noHit: 'Kein Baustein passt zur Suche.',
  noOwn: 'Noch kein eigener Baustein. Bauen oder eine Datei laden.',
  status: { verfuegbar: 'verfügbar', geplant: 'geplant', imWorkflow: 'im Workflow' } as Record<string, string>,
  /** The sign beside the name: the status is never only the grey or the colour. */
  sign: { geplant: '○', imWorkflow: '✓' } as Record<string, string>,
  /** Reading in (before the name) and writing out (after it): the same arrow in every family. */
  arrow: '→',
  /** An Übersetzer that reads a file in (`readsIn`), and an Ausgabe: the arrow's words. */
  readsInWord: 'liest ein',
  kindWord: { ausgabe: 'gibt aus' } as Record<string, string>,
  /** Why a tile cannot be placed, for `aria-disabled` and the line below. */
  reason: {
    geplant: 'geplant: noch nicht gebaut, läuft nicht',
    imWorkflow: 'steht schon im Workflow',
  } as Record<string, string>,
  own: 'eigener Baustein',
  tile: (name: string, addition: readonly string[]) => [name, ...addition].join(', '),
  /** „In Vorbereitung“: one line above the tiles, no reason per block. */
  preparingLine: 'Kursiv und grau: Bausteine in Vorbereitung, nicht in der Beta enthalten.',
  preparingWord: 'in Vorbereitung',
  row: (name: string, sentence: string) => `${name}: ${sentence}`,
  legend: '→ Name liest eine Datei ein, Name → gibt eine aus · ○ geplant · ✓ im Workflow. Klick oder Enter setzt ein, Pfeiltasten wandern.',
  inserted: (n: string) => `„${n}“ eingesetzt.`,
  build: 'Eigenen Baustein bauen',
  buildSentence: 'Ein eigener Baustein ohne Code, aus Spalten, Filtern und Regeln.',
  buildHere:
    'Den Editor für eigene Bausteine gibt es in dieser Version noch nicht. Eine fertige Baustein-Datei lässt sich hier laden.',
  load: 'Baustein-Datei laden',
};
