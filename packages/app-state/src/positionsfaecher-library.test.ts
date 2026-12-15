// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { listeFromRows } from '@lv-studio/wandler';
import { connect, type Workflow } from '@lv-studio/workflow';
import { positionTemplates } from '@lv-studio/vorlagen';
import { beforeEach, describe, expect, it } from 'vitest';
import { type ListeOnWire, onWire } from './liste-read.js';
import { templateForListe, templateOf, templateToLibrary } from './positionsfaecher.js';
import { useStore } from './store.js';

// Two fictional door lists of different offices: one says „Typ“ and „Breite [m]“, the other
// „Türtyp“ and „Rohbaubreite [mm]“. Both are Listen of Türen.
const rows = (csv: string) => csv.split('\n').map((line) => line.split(';'));
const liste = (csv: string, name: string): ListeOnWire => onWire(listeFromRows(rows(csv), { name, listType: 'tueren', headerRow: 0 }).liste);
const A = liste(['Tür-Nr.;Typ;Breite [m];Höhe [m];Zarge', 'T1;Innentür;1,01;2,135;Stahl', 'T2;Innentür;1,01;2,135;Stahl'].join('\n'), 'A.csv');
const B = liste(['Nr.;Türtyp;Rohbaubreite [mm];Lichte Höhe [mm]', '1;Innentür;885;2010'].join('\n'), 'B.csv');

const VORLAGE = [{ field: 'Typ' }, ', ', { field: 'Breite' }, ' × ', { field: 'Höhe' }, ' ', { unit: 'Breite' }, '\nZarge: ', { field: 'Zarge' }];

describe('Positionsvorlagen in the library point to the standard columns of the Listenart (KA6.4)', () => {
  it('names a standard column by its standard name, another column by its own (and says so)', () => {
    expect(templateToLibrary(VORLAGE, A)).toEqual({
      parts: [{ field: 'Türtyp' }, ', ', { field: 'Breite' }, ' × ', { field: 'Höhe' }, ' ', { unit: 'Breite' }, '\nZarge: ', { field: 'Zarge' }],
      ownNames: ['Zarge'],
    });
  });

  it('finds the columns of another list of the kind, and names what it does not have', () => {
    const { parts } = templateToLibrary(VORLAGE, A);
    expect(templateForListe(parts, B)).toEqual({
      template: [{ field: 'Türtyp' }, ', ', { field: 'Rohbaubreite' }, ' × ', { field: 'Lichte Höhe' }, ' ', { unit: 'Rohbaubreite' }, '\nZarge: ', { field: 'Zarge' }],
      missing: ['Zarge'],
    });
    // In its own list every field finds its column again.
    expect(templateForListe(parts, A)).toEqual({ template: VORLAGE, missing: [] });
  });

  it('keeps a field written out by its Legende written out, both ways (NE13.4)', () => {
    const written = [{ field: 'Typ', writtenOut: true as const }, ' ', { field: 'Zarge' }];
    const { parts } = templateToLibrary(written, A);
    expect(parts).toEqual([{ field: 'Türtyp', writtenOut: true }, ' ', { field: 'Zarge' }]);
    expect(templateForListe(parts, B).template).toEqual([{ field: 'Türtyp', writtenOut: true }, ' ', { field: 'Zarge' }]);
    expect(templateOf({ template: [{ field: 'Typ', writtenOut: true }, { field: 'Zarge', writtenOut: 'ja' }] })).toEqual([
      { field: 'Typ', writtenOut: true },
      { field: 'Zarge' },
    ]);
  });
});

describe('the store keeps a block’s Positionsvorlage in the library and takes one into a block', () => {
  beforeEach(() => {
    let wf: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'liste', definition: 'liste', config: { listType: 'tueren' } },
        { id: 'tueren-a', definition: 'list2lv', config: { uses: { Typ: 'trennt' }, template: VORLAGE } },
        { id: 'liste-b', definition: 'liste', config: { listType: 'tueren' } },
        { id: 'tueren-b', definition: 'list2lv', config: {} },
      ],
      connections: [],
    };
    wf = connect(connect(wf, 'liste', 'tueren-a'), 'liste-b', 'tueren-b');
    // What the last run handed on: each Liste on its wire.
    const outputs = new Map([
      ['liste', { list: [A] }],
      ['liste-b', { list: [B] }],
    ]);
    useStore.setState({
      workflow: wf,
      runReport: { ran: [], skipped: [], outputs } as never,
      library: { format: 'lvstudio-bibliothek/1', eintraege: [] },
    });
  });

  it('saves the Vorlage under a name, its fields by standard column, and takes it into the other block', () => {
    const s = useStore.getState();
    const saved = s.positionTemplateSave('tueren-a', 'Innentür mit Zarge');
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.meldungen).toEqual(['Keine Standardspalte der Listenart, unter ihrem eigenen Namen gespeichert: „Zarge“.']);
    const [entry] = positionTemplates(useStore.getState().library, 'tueren');
    expect(entry?.titel).toBe('Innentür mit Zarge');

    const taken = useStore.getState().positionTemplateTake('tueren-b', entry?.id as string);
    expect(taken.ok && taken.meldungen).toEqual(['Nicht in der Liste „B.csv“: „Zarge“; diese Felder bleiben ohne Wert.']);
    const config = useStore.getState().workflow.blocks.find((b) => b.id === 'tueren-b')?.config ?? {};
    expect(templateOf(config)?.filter((p) => typeof p !== 'string')).toEqual([
      { field: 'Türtyp' },
      { field: 'Rohbaubreite' },
      { field: 'Lichte Höhe' },
      { unit: 'Rohbaubreite' },
      { field: 'Zarge' },
    ]);
  });

  it('refuses a block without Vorlage, an entry that is none, and a block that is not „Listen → Positionen“', () => {
    const s = useStore.getState();
    expect(s.positionTemplateSave('tueren-b', 'Leer')).toEqual({ ok: false, grund: 'Der Baustein hat keine Positionsvorlage.' });
    expect(s.positionTemplateSave('liste', 'X')).toEqual({ ok: false, grund: 'Kein Baustein „Listen → Positionen“.' });
    expect(s.positionTemplateTake('tueren-b', 'gibt-es-nicht@1').ok).toBe(false);
  });
});
