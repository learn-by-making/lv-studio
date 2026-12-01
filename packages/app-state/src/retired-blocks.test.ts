// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { addWorkflowKindWired, allBlocks, blockOf, workflowKindOf } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { navigationModel } from './navigation.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const st = () => useStore.getState();
const sp = () => useStack.getState();
const TRACK = 'rohbau/lv-erstellung';

/** The live positions of title 00 as the planner sees them: OZ, Kurztext, unit, quantity or „fehlt“. */
function titleZero(): string[] {
  return (st().project?.positions ?? [])
    .filter((p) => p.title === '00' && !p.flags.isRemoved)
    .map((p) => `${p.oz} | ${p.source.shortText} | ${p.unit} | ${p.quantityMissing ? 'fehlt' : p.source.quantity}`);
}

/**
 * A project as it was saved before the three Bausteine and the kind „Übergeordnete Positionen“ were
 * retired: the Rohbau LV-Erstellung with a node of that kind, built from its
 * template, one value entered in the Baustelleneinrichtung. Returned as the saved file's text.
 */
async function oldProjectFile(): Promise<string> {
  sp().newProject('2d', 'Altprojekt', [{ name: 'Rohbau', lotNr: '01' }]);
  sp().openTrack(TRACK);
  useStore.setState({ workflow: addWorkflowKindWired(st().workflow, 'overarching').workflow });
  const be = blockOf(st().workflow, 'baustelleneinrichtung');
  if (!be) throw new Error('keine Baustelleneinrichtung');
  expect(st().overarchingInputsSet(be.id, { container: 2 }).ok).toBe(true);
  const scaffold = blockOf(st().workflow, 'geruest');
  if (!scaffold) throw new Error('kein Gerüst');
  const facades = [
    { fassade: 'Nord', laenge: 32.5, hoehe: 11 },
    { fassade: 'Süd', laenge: 32.5, hoehe: 11 },
    { fassade: 'Ost', laenge: 14, hoehe: null },
  ];
  expect(st().overarchingInputsSet(scaffold.id, { fassaden: facades }).ok).toBe(true);
  await st().generateLv();
  return sp().saveStack();
}

/** The positions of title 00 before the retirement (taken from the behaviour of 18 Nov 2026). */
const BEFORE: string[] = [
  '1.00.0010 | Baustelleneinrichtung einrichten | psch | 1',
  '1.00.0020 | Baustelleneinrichtung räumen | psch | 1',
  '1.00.0030 | Baustelleneinrichtung vorhalten | Mon | fehlt',
  '1.00.0040 | Baustelleneinrichtungsfläche | m² | fehlt',
  '1.00.0050 | Bauzaun | m | fehlt',
  '1.00.0060 | Container vorhalten | StMo | fehlt',
  '1.00.0070 | Baustromversorgung | psch | fehlt',
  '1.00.0080 | Bauwasserversorgung | psch | fehlt',
  '1.00.0510 | Fassadengerüst, Grundstandzeit | m² | 715',
  '1.00.0520 | Fassadengerüst, Vorhaltung über die Grundstandzeit | m²Wo | fehlt',
  '1.00.0710 | Stundenlohnarbeiten Facharbeiter | h | fehlt',
  '1.00.0720 | Stundenlohnarbeiten Helfer | h | fehlt',
  '1.00.0730 | Stundenlohnarbeiten Polier | h | fehlt',
  '1.00.0740 | Werkplanung | psch | 1',
  '1.00.0750 | Montageplanung | psch | 1',
];

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  st().newProject();
});

describe('a stored project with the retired Bausteine and kind keeps them working', () => {
  it('opens, runs, and yields the same positions as before', async () => {
    const text = await oldProjectFile();
    const made = titleZero();
    useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
    st().newProject();
    expect(sp().loadStack(text, 'altprojekt.lvstudio').ok).toBe(true);
    sp().openTrack(TRACK);
    const node = st().workflow.blocks.find((b) => workflowKindOf(b) === 'overarching');
    expect(node?.label).toBe('Übergeordnete Positionen');
    expect(allBlocks(st().workflow).map((f) => f.block.definition)).toEqual(expect.arrayContaining(['baustelleneinrichtung', 'geruest', 'stundenlohn']));
    await st().generateLv();
    const skipped = st().runReport?.skipped ?? [];
    expect(skipped.filter((x) => /Baustelleneinrichtung|Gerüst|Stundenlohn/.test(x.label))).toEqual([]);
    expect(titleZero()).toEqual(made);
    expect(titleZero()).toEqual(BEFORE);
    // A second, new instance is still refused there: the project keeps what it has, nothing more.
    const before = st().workflow;
    expect(st().addBlockToWorkflow('geruest')).toMatch(/^„Gerüst“ wird nicht mehr angeboten: /);
    expect(st().workflow).toBe(before);
  }, 60_000);
});

describe('a new project has nothing of „Übergeordnete Positionen“', () => {
  it('no node of the kind, none of the three blocks, no Fahrplan step and no Spur of the old phase', () => {
    sp().newProject('2d', 'Neu', [{ name: 'Rohbau', lotNr: '01' }, { name: 'Maler', lotNr: '09' }]);
    const stack = sp().stack;
    if (!stack) throw new Error('kein Stapel');
    expect(stack.tracks.some((t) => t.phase === 'uebergeordnet')).toBe(false);
    for (const t of stack.tracks) {
      expect(t.workflow.blocks.some((b) => workflowKindOf(b) === 'overarching'), t.id).toBe(false);
      expect(allBlocks(t.workflow).some((f) => ['baustelleneinrichtung', 'geruest', 'stundenlohn'].includes(f.block.definition)), t.id).toBe(false);
      expect(t.steps.some((x) => ['baustelleneinrichtung', 'geruest', 'planung', 'titel'].includes(x.id)), t.id).toBe(false);
    }
    sp().openTrack(TRACK);
    const nav = navigationModel(stack, TRACK);
    expect(nav.workflows.length).toBeGreaterThan(0);
    expect(nav.workflows.some((w) => w.label === 'Übergeordnete Positionen' || w.phase === 'uebergeordnet')).toBe(false);
  });
});
