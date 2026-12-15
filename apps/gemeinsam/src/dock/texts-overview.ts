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
  noHit: 'kein Treffer',
  noOwn: 'noch kein eigener Baustein',
  status: { verfuegbar: 'verfügbar', geplant: 'geplant', imWorkflow: 'im Workflow' } as Record<string, string>,
  /** The sign beside the name: the status is never only the grey or the colour. */
  sign: { geplant: '○', imWorkflow: '✓' } as Record<string, string>,
  /** Reading in (before the name) and writing out (after it): the same arrow in every family. */
  arrow: '→',
  /** An Übersetzer that reads a file in (`readsIn`), and an Ausgabe: the arrow's words. */
  readsInWord: 'liest ein',
  kindWord: { ausgabe: 'gibt aus' } as Record<string, string>,
  /** Why a tile cannot be placed: its accessible name, its tooltip and the hint on a click. */
  reason: {
    geplant: 'geplant: noch nicht gebaut, läuft nicht',
    imWorkflow: 'steht schon im Workflow',
  } as Record<string, string>,
  own: 'eigener Baustein',
  tile: (name: string, addition: readonly string[]) => [name, ...addition].join(', '),
  /** „In Vorbereitung“ (italic and grey): the word in the tile's name and tooltip, no reason per block. */
  preparingWord: 'in Vorbereitung',
  /** A tile's tooltip: the name, the first sentence about the block and why it cannot be placed. */
  row: (name: string, sentence: string) => `${name}: ${sentence}`,
  inserted: (n: string) => `„${n}“ eingesetzt.`,
  build: 'Eigenen Baustein bauen',
  buildHere:
    'Den Editor für eigene Bausteine gibt es in dieser Version noch nicht. Eine fertige Baustein-Datei lässt sich hier laden.',
  load: 'Baustein-Datei laden',
};
