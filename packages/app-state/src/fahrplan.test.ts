// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { addNote, createStack, type ProjectStack } from '@lv-studio/stapel';
import { addBlock, connect, emptyWorkflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { factsForTrack, sourcesLoaded, stepsForTrack, documentsKind } from './fahrplan.js';
import { useStore } from './store.js';

const W = { now: '2026-10-21T10:00:00.000Z', who: 'test' };
const engine = () => useStore.getState();

function stack(): ProjectStack {
  return createStack({ name: 'X', template: '2d', trades: ['Bodenbelag'], now: W.now });
}

beforeEach(() => {
  useStore.getState().newProject();
});

describe('fahrplan', () => {
  it('a list Spur has a source: Listen → LV reads its own file', () => {
    let wf = emptyWorkflow('Liste');
    wf = addBlock(wf, 'list2lv').workflow;
    wf = addBlock(wf, 'lv').workflow;
    wf = connect(wf, 'list2lv', 'lv');
    useStore.setState({ workflow: wf, listTable: null });
    const s = stack();
    const before = stepsForTrack(engine(), s, 'bodenbelag/lv-erstellung')[0];
    expect(before).toMatchObject({ id: 'quellen', state: 'fehlt', count: '0 von 1' });
    useStore.setState({ listTable: { header: ['Typ'], rows: [['T1']] } });
    expect(sourcesLoaded(engine())).toBe(1);
    expect(stepsForTrack(engine(), s, 'bodenbelag/lv-erstellung')[0]).toMatchObject({
      state: 'erledigt',
      count: '1 von 1',
    });
  });

  it('classifies Unterlagen by kind and file name', () => {
    expect(documentsKind({ kind: 'raumliste', fileName: 'a.xlsx' })).toBe('raumliste');
    expect(documentsKind({ kind: 'datei', fileName: '05_Kostenberechnung_Lose.xlsx' })).toBe(
      'kosten',
    );
    expect(documentsKind({ kind: 'bim', fileName: 'Modell.ifc' })).toBe('plan');
    expect(documentsKind({ kind: 'x', fileName: 'readme' })).toBeNull();
  });

  it('grundlagen counts from the project; offene Punkte from the stack', () => {
    const s0 = stack();
    const p = engine().project;
    if (!p) throw new Error('kein Projekt');
    const input = (fileName: string, kind: string) => ({
      id: fileName,
      fileName,
      kind,
      importedAt: W.now,
      checksum: 'x',
      byteLength: 1,
    });
    useStore.setState({
      project: {
        ...p,
        inputs: [input('Raumliste.xlsx', 'raumliste'), input('Kosten.xlsx', 'kostenberechnung')],
      },
    });
    const g = stepsForTrack(engine(), s0, 'grundlagen');
    expect(g.map((x) => x.state)).toEqual(['offen', 'erledigt', 'erledigt']);

    // The LV-Erstellung (lvprojekt/4) counts like Mengen & Preise did: no export facts of its own.
    const e = factsForTrack(engine(), s0, 'bodenbelag/lv-erstellung');
    expect(e.export).toBeUndefined();

    const s1 = addNote(s0, 'bodenbelag/lv-erstellung', { text: 'Frage an den Bauherrn' }, W);
    const o = stepsForTrack(engine(), s1, 'offen');
    expect(o[0]).toMatchObject({ id: 'sammeln' });
  });

  it('a Spur that is not open keeps its last report: the LV-Erstellung', () => {
    const s0 = stack();
    const steps = stepsForTrack(engine(), s0, 'bodenbelag/lv-erstellung', 'grundlagen');
    expect(steps).toEqual(s0.tracks.find((x) => x.id === 'bodenbelag/lv-erstellung')?.steps);
  });
});
