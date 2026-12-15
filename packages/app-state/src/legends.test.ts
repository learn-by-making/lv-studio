// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { legendsIn } from '@lv-studio/vorlagen';
import { listeFromRows } from '@lv-studio/wandler';
import type { Workflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { listeBehaviour } from './blocks/liste.js';
import { legendColumnName, legendLinePatch, legendsOf, legendsOffered } from './legends.js';
import { type ListeOnWire, onWire } from './liste-read.js';
import type { RunnerContext } from './runners.js';
import { useStore } from './store.js';

// Fictional room lists of two offices: one says „Bodenbelag“, the other „Belag Boden“; and a list of
// stair flights of no Listenart with its own column „Belag“.
const rows = (csv: string) => csv.split('\n').map((line) => line.split(';'));
const liste = (csv: string, name: string, listType: 'raeume' | 'andere'): ListeOnWire =>
  onWire(listeFromRows(rows(csv), { name, listType, headerRow: 0 }).liste);
const A = liste(
  ['Raum-Nr.;Raumname;Bodenbelag', '0.01;Flur;KAU', '0.02;Klasse;LIN', '0.03;Klasse;LIN'].join(
    '\n',
  ),
  'A.csv',
  'raeume',
);
const B = liste(['Nr.;Raum;Belag Boden', '1;Büro;TEP', '2;Flur;LIN'].join('\n'), 'B.csv', 'raeume');
const STAIRS = liste(['Lauf;Belag', 'Lauf 1;KAU'].join('\n'), 'Treppen.csv', 'andere');

describe('a Liste block keeps its legends in its config, by column key (NE13.2)', () => {
  it('sets, replaces and removes lines; reads only well-formed ones', () => {
    let config: Record<string, unknown> = { listType: 'raeume' };
    config = { ...config, ...legendLinePatch(config, 'bodenbelag', 'LIN', 'Linoleum') };
    config = { ...config, ...legendLinePatch(config, 'bodenbelag', 'KAU', 'Kautschuk') };
    config = { ...config, ...legendLinePatch(config, 'raumname', 'Kl', 'Klassenraum') };
    expect(legendsOf(config)).toEqual({
      bodenbelag: [
        { short: 'LIN', word: 'Linoleum' },
        { short: 'KAU', word: 'Kautschuk' },
      ],
      raumname: [{ short: 'Kl', word: 'Klassenraum' }],
    });
    config = { ...config, ...legendLinePatch(config, 'raumname', 'Kl', '') };
    expect(Object.keys(legendsOf(config))).toEqual(['bodenbelag']);
    expect(legendsOf({ legenden: 'LIN' })).toEqual({});
    expect(legendsOf({ legenden: { x: [{ short: 'A' }] } })).toEqual({});
  });

  it('puts them beside the columns of the Liste it hands on; the values stay as the file said', () => {
    const file = {
      name: 'A.csv',
      inhalt: ['Raum-Nr.;Raumname;Bodenbelag', '0.01;Flur;KAU', '0.02;Klasse;LIN'].join('\n'),
    };
    const runner = listeBehaviour.runner?.({ files: () => file } as unknown as RunnerContext);
    const out = runner?.({
      instance: {
        id: 'liste',
        definition: 'liste',
        config: {
          listType: 'raeume',
          legenden: { bodenbelag: [{ short: 'LIN', word: 'Linoleum' }] },
        },
      },
      inputs: {},
    } as never) as { list: ListeOnWire[] };
    const [read] = out.list;
    expect(read?.spalten.find((s) => s.key === 'bodenbelag')?.legende).toEqual([
      { short: 'LIN', word: 'Linoleum' },
    ]);
    expect(read?.zeilen.map((z) => z.bodenbelag)).toEqual(['KAU', 'LIN']);
  });

  it('names a column by its standard column of the Listenart, else by its own name', () => {
    expect(legendColumnName(A, 'bodenbelag')).toEqual({ spalte: 'Belag Boden', standard: true });
    expect(legendColumnName(STAIRS, 'belag')).toEqual({ spalte: 'Belag', standard: false });
    expect(legendColumnName(A, 'gibt-es-nicht')).toBeUndefined();
  });
});

describe('the store keeps a column’s legend in the library and takes one into another Liste (NE13.2)', () => {
  const workflow: Workflow = {
    id: 'w',
    name: 't',
    blocks: [
      {
        id: 'liste-a',
        definition: 'liste',
        config: {
          listType: 'raeume',
          legenden: {
            bodenbelag: [
              { short: 'LIN', word: 'Linoleum' },
              { short: 'KAU', word: 'Kautschuk' },
            ],
          },
        },
      },
      { id: 'liste-b', definition: 'liste', config: { listType: 'raeume' } },
      { id: 'treppen', definition: 'liste', config: { listType: 'andere' } },
    ],
    connections: [],
  };
  beforeEach(() => {
    useStore.setState({
      workflow,
      runReport: {
        ran: [],
        skipped: [],
        outputs: new Map([
          ['liste-a', { list: [A] }],
          ['liste-b', { list: [B] }],
          ['treppen', { list: [STAIRS] }],
        ]),
      } as never,
      library: { format: 'lvstudio-bibliothek/1', eintraege: [] },
    });
  });

  it('saves under a name by the standard column, offers it first to that column of another room list, and takes it', () => {
    const saved = useStore.getState().legendSave('liste-a', 'bodenbelag', 'Bodenbeläge');
    expect(saved).toMatchObject({
      ok: true,
      text: 'Legende „Bodenbeläge“ in der Bibliothek',
      meldungen: [],
    });
    const library = useStore.getState().library;
    // The library file is written as /3 once it holds a Legende.
    expect(JSON.parse(useStore.getState().libraryFile().text).format).toBe('lvstudio-bibliothek/3');
    const [entry] = legendsIn(library);
    expect(entry?.inhalt).toEqual({
      art: 'legende',
      listenart: 'raeume',
      spalte: 'Belag Boden',
      zeilen: [
        { kurz: 'LIN', wort: 'Linoleum' },
        { kurz: 'KAU', wort: 'Kautschuk' },
      ],
    });
    // The same again is no new Fassung.
    expect(useStore.getState().legendSave('liste-a', 'bodenbelag', 'Bodenbeläge')).toMatchObject({
      ok: true,
      text: 'Legende „Bodenbeläge“ unverändert',
    });

    expect(legendsOffered(library, B, 'belag_boden')).toEqual([
      { id: entry?.id, titel: 'Bodenbeläge', spalte: 'Belag Boden', fits: true },
    ]);
    // Another column of no Listenart is offered it too, but not as its own.
    expect(legendsOffered(library, STAIRS, 'belag')[0]?.fits).toBe(false);

    const taken = useStore.getState().legendTake('liste-b', 'belag_boden', entry?.id as string);
    expect(taken).toMatchObject({ ok: true, text: 'Legende „Bodenbeläge“ übernommen' });
    const config =
      useStore.getState().workflow.blocks.find((b) => b.id === 'liste-b')?.config ?? {};
    expect(legendsOf(config)).toEqual({
      belag_boden: [
        { short: 'LIN', word: 'Linoleum' },
        { short: 'KAU', word: 'Kautschuk' },
      ],
    });
  });

  it('says a column of its own name, and refuses a column without legend, an entry that is none, and another block', () => {
    useStore.setState({
      workflow: {
        ...workflow,
        blocks: workflow.blocks.map((b) =>
          b.id === 'treppen'
            ? {
                ...b,
                config: {
                  listType: 'andere',
                  legenden: { belag: [{ short: 'KAU', word: 'Kautschuk' }] },
                },
              }
            : b,
        ),
      },
    });
    const own = useStore.getState().legendSave('treppen', 'belag', 'Treppenbeläge');
    expect(own.ok && own.meldungen).toEqual([
      'Keine Standardspalte der Listenart, unter ihrem eigenen Namen „Belag“ gespeichert.',
    ]);
    const s = useStore.getState();
    expect(s.legendSave('liste-b', 'belag_boden', 'Leer')).toEqual({
      ok: false,
      grund: 'Die Spalte hat keine Legende.',
    });
    expect(s.legendTake('liste-b', 'belag_boden', 'gibt-es-nicht@1').ok).toBe(false);
    expect(s.legendSave('w', 'x', 'X')).toEqual({ ok: false, grund: 'Kein Baustein „Liste“.' });
  });
});
