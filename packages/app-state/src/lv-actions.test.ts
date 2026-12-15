// @vitest-environment jsdom
import { hasBlock } from '@lv-studio/workflow';
import 'fake-indexeddb/auto';
import { DEMO_IFC, DEMO_IFC_FILE } from '@lv-studio/bim';
import { parseProject, serializeProject } from '@lv-studio/core';
import { DEFAULT_OZ_MASK, emptyProject, type Position } from '@lv-studio/lv-model';
import { trackById } from '@lv-studio/stapel';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFrom, projectWithWorkState } from './work-state.js';
import { lvItems, lvItemsInTheStack } from './items-from-lv.js';
import { useStack } from './stack-store.js';
import { withOz } from './lv-actions.js';
import { positionKindNotExportiert, useStore } from './store.js';

let clock = 0;
beforeEach(() => {
  clock = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    ifcPerTrack: {},
    now: () => `2026-10-21T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
  useStore.setState({ clipboard: null });
});

const s = () => useStore.getState();
const st = () => useStack.getState();
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
const byKey = (key: string) => s().project?.positions.find((p) => p.key === key) as Position;
/** The Gliederungspunkte that take positions: none below them (gbn/23; the level-1 one above holds Gliederungspunkte). */
const leaves = () => {
  const titles = s().project?.titles ?? [];
  return titles.filter((t) => !titles.some((c) => c.key.startsWith(`${t.key}.`)));
};

describe('LV editing actions on the demo', () => {
  it('delete stays „entfernt" through a regeneration; undo and redo are logged', async () => {
    await s().startDemo();
    const key = live()[1]?.key as string;
    const logBefore = s().project?.log.length ?? 0;
    const r = s().deletePositions([key]);
    expect(r.ok).toBe(true);
    await s().generateLv();
    expect(byKey(key).flags.isRemoved).toBe(true);
    expect(byKey(key).deleted).toBeDefined();

    expect(s().canUndoLv()).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(byKey(key).flags.isRemoved).toBeUndefined();
    expect(s().redoLv().ok).toBe(true);
    expect(byKey(key).flags.isRemoved).toBe(true);
    const texts = s().project?.log.map((e) => e.text) ?? [];
    expect(texts.some((t) => t.startsWith('Rückgängig: Löschen'))).toBe(true);
    expect(texts.some((t) => t.startsWith('Wiederholt: Löschen'))).toBe(true);
    // Append-only: nothing was removed from the log.
    expect(s().project?.log.length).toBeGreaterThan(logBefore + 2);
  });

  it('a moved generated position keeps its key, rooms and new OZ through a regeneration', async () => {
    await s().startDemo();
    const titles = leaves();
    expect(titles.length).toBeGreaterThan(1);
    const from = live().find((p) => p.title === titles[1]?.key) as Position;
    const r = s().movePositions([from.key], { title: titles[0]?.key as string, index: 0 });
    expect(r.ok).toBe(true);
    const moved = byKey(from.key);
    expect(moved.title).toBe(titles[0]?.key);
    expect(moved.ozSet).toBe(true);
    await s().generateLv();
    const again = byKey(from.key);
    expect(again.oz).toBe(moved.oz);
    expect(again.contributions.length).toBe(from.contributions.length);
    expect(again.module).toBe(from.module);
  });

  it('inserts, duplicates, sets the Positionsart, renumbers by mask, and says GAEB does not carry the art', async () => {
    await s().startDemo();
    const first = live()[0] as Position;
    const t = s().insertTitle(99, 'Zulagen', '1');
    expect(t.ok).toBe(true);
    const titleKey = (t.ok && t.keys[0]) as string;
    const h = s().insertHinweistext({ title: titleKey }, 'Hinweis\nNur nach Abstimmung.');
    expect(h.ok).toBe(true);
    const d = s().duplicatePositions([first.key]);
    expect(d.ok && byKey(d.keys[0] as string).manual).toBe(true);
    expect(s().setPositionKind([first.key], 'bedarf').ok).toBe(true);
    expect(positionKindNotExportiert(s().project?.positions ?? [])).toContain('nicht in GAEB');
    s().setLvOptions({ mask: { ...DEFAULT_OZ_MASK, step: 100 } });
    expect(s().renumberLv().ok).toBe(true);
    expect(live().every((p) => /\.\d\d\.\d{4}$/.test(p.oz))).toBe(true);
    expect(byKey(first.key).oz.endsWith('0100')).toBe(true);
    await s().generateLv();
    expect(byKey(first.key).kind).toBe('bedarf');
    expect(s().project?.titles.some((x) => x.name === 'Zulagen')).toBe(true);
  });

  it('cut and paste in the same LV moves the same position; copy pastes hand copies', async () => {
    await s().startDemo();
    const titles = leaves();
    const p = live()[0] as Position;
    const z = s().cutPositions([p.key]);
    expect(z?.tsv.split('\n')[0]).toContain('Kurztext');
    expect(byKey(p.key).flags.isRemoved).toBe(true);
    const r = s().pastePositions({ title: titles[1]?.key as string });
    expect(r.ok).toBe(true);
    expect(byKey(p.key).flags.isRemoved).toBeUndefined();
    expect(byKey(p.key).title).toBe(titles[1]?.key);

    s().copyPositions([p.key]);
    const before = live().length;
    const c = s().pastePositions({ title: titles[0]?.key as string });
    expect(c.ok).toBe(true);
    expect(live().length).toBe(before + 1);
    // A table from Excel without a header is refused, not guessed.
    expect(s().pastePositions({ title: titles[0]?.key as string }, '1\t2\t3').ok).toBe(false);
  });

  it('resolves a conflict in the row, logged and undoable', async () => {
    await s().startDemo();
    const p = live()[0] as Position;
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    useStore.setState({
      project: {
        ...project,
        positions: project.positions.map((x) =>
          x.key === p.key
            ? {
                ...x,
                overrides: { quantity: { value: 1, original: 2, date: 'd', reason: 'Aufmaß' } },
                conflicts: { quantity: { source: x.source.quantity, manual: 1 } },
              }
            : x,
        ),
      },
    });
    const r = s().resolveConflict(p.key, 'quantity', 'manual');
    expect(r.ok).toBe(true);
    expect(byKey(p.key).conflicts.quantity).toBeUndefined();
    expect(byKey(p.key).overrides.quantity?.original).toBe(p.source.quantity);
    expect(s().project?.log[0]?.text).toContain('manueller Wert bleibt');
    s().undoLv();
    expect(byKey(p.key).conflicts.quantity).toBeDefined();
  });

  it('lists new source values after a source change and acknowledges them per row and all', async () => {
    await s().startDemo();
    s().sourceValuesRemember('Raumliste_Stand2.csv');
    const rooms = s().rooms.map((r, i) =>
      i === 0 && r.floorArea != null ? { ...r, floorArea: r.floorArea + 10 } : r,
    );
    useStore.setState({ rooms });
    await s().generateLv();
    const open = s().sourceValues.open;
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((a) => a.kind === 'geaendert')).toBe(true);
    const first = open[0];
    if (!first) throw new Error('keine Änderung');
    expect(s().confirmSourceValues({ key: first.key, feld: first.field }).ok).toBe(true);
    expect(s().sourceValues.open.length).toBe(open.length - 1);
    s().confirmSourceValues({ alle: true });
    expect(s().sourceValues.open).toEqual([]);
    const entry = s().project?.log.find((e) =>
      e.text.startsWith('Neue Quellwerte bestätigt (alle)'),
    );
    expect(entry?.details?.sections[0]?.rows.length).toBe(open.length - 1);
  });
});

describe('per-Spur working state', () => {
  it('notes, list table, check rules and the undo stack survive a Spur switch and a save', () => {
    st().newProject('2d', 'Lindenhof', ['Bodenbelag', 'Türen']);
    s().addNote();
    s().setCheckRule(Object.keys(s().checkRules)[0] as never, 1.23);
    s().addManualPosition();
    const key = s().project?.positions[0]?.key as string;
    s().deletePositions([key]);
    expect(s().notes).toHaveLength(1);

    expect(st().openTrack('tueren/lv-erstellung')).toBe(true);
    // Nothing of Bodenbelag leaks into Türen.
    expect(s().notes).toEqual([]);
    expect(s().canUndoLv()).toBe(false);
    // The list of a project from before KA6 travels with its Spur as it came (nothing reads it).
    useStore.setState({ workStateList: { file: 'Tuerliste.csv' } });

    expect(st().openTrack('bodenbelag/lv-erstellung')).toBe(true);
    expect(s().notes).toHaveLength(1);
    expect(s().workStateList).toBeNull();
    expect(Object.values(s().checkRules)[0]?.value).toBe(1.23);
    expect(s().canUndoLv()).toBe(true);
    expect(s().project?.positions.find((p) => p.key === key)?.flags.isRemoved).toBe(true);

    const text = st().saveStack();
    useStore.getState().newProject();
    expect(st().loadStack(text).ok).toBe(true);
    st().openTrack('tueren/lv-erstellung');
    expect(s().workStateList).toEqual({ file: 'Tuerliste.csv' });
    st().openTrack('bodenbelag/lv-erstellung');
    expect(s().notes).toHaveLength(1);
    expect(s().undoLv().ok).toBe(true);
    expect(s().project?.positions.find((p) => p.key === key)?.flags.isRemoved).toBeUndefined();
  });

  it('a single .gbn keeps the working state and the workflow', () => {
    s().addNote();
    s().addBlockToWorkflow('mengencheck');
    const folded = projectWithWorkState(s());
    if (!folded) throw new Error('kein Projekt');
    const reopened = parseProject(serializeProject(folded));
    useStore.getState().newProject();
    expect(s().notes).toEqual([]);
    s().loadProject(reopened, 'x.gbn');
    expect(s().notes).toHaveLength(1);
    expect(s().workflow.blocks.some((b) => b.definition === 'mengencheck')).toBe(true);
  });

  it('keeps the IFC model per Spur in memory only, and says „IFC erneut laden" after reopening', () => {
    st().newProject('bim', 'Kranhafen', ['Bodenbelag', 'Maler']);
    s().readIfc(DEMO_IFC, DEMO_IFC_FILE);
    expect(s().bim.model).not.toBeNull();
    st().openTrack('maler/lv-erstellung');
    expect(s().bim.model).toBeNull();
    st().openTrack('bodenbelag/lv-erstellung');
    expect(s().bim.model).not.toBeNull();
    expect(s().ifcHint).toBeNull();

    const text = st().saveStack();
    expect(text).not.toContain('ISO-10303-21');
    st().loadStack(text);
    st().openTrack('bodenbelag/lv-erstellung');
    expect(s().bim.model).toBeNull();
    expect(s().ifcHint).toContain('erneut laden');
    expect(s().ifcHint).toContain(DEMO_IFC_FILE);
  });

  it('the working state leaves out what is empty', () => {
    const a = workStateFrom(s());
    expect(a.notes).toBeUndefined();
    expect(a.list).toBeUndefined();
    expect(a.workflow).toBeDefined();
  });
});

describe('module switch and points', () => {
  it('switches a module off and on through the stack, with a German report', () => {
    st().newProject('2d', 'Lindenhof', ['Bodenbelag']);
    const from = st().moduleSwitch('flaechen', false);
    expect(from.ok).toBe(true);
    expect(from.report.length).toBeGreaterThan(0);
    // lvprojekt/4: the block sits in the Mengen node of the LV-Erstellung.
    expect(hasBlock(s().workflow, 'flaechengewerke')).toBe(false);
    const on = st().moduleSwitch('flaechen', true);
    expect(on.ok).toBe(true);
    expect(hasBlock(s().workflow, 'flaechengewerke')).toBe(true);
    expect(st().stack?.modules?.flaechen).toBe(true);
  });

  it('collects conflicts, unpriced positions and unacknowledged values as points with stable keys', () => {
    const project = emptyProject('x');
    const p: Position = {
      key: 'k1',
      oz: '1.01.0010',
      title: '01',
      unit: 'm²',
      source: { shortText: 'Estrich', longText: '', quantity: 5 },
      unitPrice: null,
      contributions: [],
      skipped: [],
      formula: '',
      overrides: { quantity: { value: 4, original: 3, date: 'd', reason: 'r' } },
      unlocked: {},
      conflicts: { quantity: { source: 5, manual: 4 } },
      changes: {},
      flags: {},
    };
    const items = lvItems({
      project: { ...project, positions: [p] },
      track: 'a/mengen',
      sourceValues: {
        file: 'neu.xlsx',
        before: null,
        open: [
          {
            key: 'k1',
            oz: '1.01.0010',
            title: '01',
            shortText: 'Estrich',
            field: 'quantity',
            before: 3,
            next: 5,
            difference: 2,
            kind: 'geaendert',
          },
        ],
      },
    });
    expect(items.map((x) => x.source)).toEqual([
      'konflikt:a/mengen:k1:quantity',
      'quellwerte:a/mengen',
      'preise:a/mengen',
    ]);
    expect(items[1]?.topic).toContain('neu.xlsx');

    st().newProject('2d', 'Lindenhof', ['Bodenbelag', 'Maler']);
    s().addManualPosition();
    st().openTrack('maler/lv-erstellung');
    const inTheStack = lvItemsInTheStack(st().stack!, s(), st().activeTrack);
    expect(inTheStack.some((x) => x.source === 'preise:bodenbelag/lv-erstellung')).toBe(true);
    expect(trackById(st().stack!, 'bodenbelag/lv-erstellung').content).toBeDefined();
  });
});

describe('undo labels name their positions (visible history)', () => {
  const p = (key: string, oz: string) => ({ key, oz }) as Position;
  const lv = (...ps: Position[]) => ({ titles: [], positions: ps });
  it('names up to three OZ, then how many more; no keys, no OZ', () => {
    const a = lv(p('a', '1.01.0010'), p('b', '1.01.0020'), p('c', '1.01.0030'), p('d', '1.01.0040'), p('e', '1.01.0050'));
    expect(withOz('Löschen', ['a'], a, a)).toBe('Löschen 1.01.0010');
    expect(withOz('Löschen', ['a', 'b', 'c', 'd', 'e'], a, a)).toBe('Löschen 1.01.0010, 1.01.0020, 1.01.0030 und 2 weitere');
    expect(withOz('Neu nummerieren', [], a, a)).toBe('Neu nummerieren');
    // a moved position is named by its new OZ
    expect(withOz('Verschieben', ['a'], a, lv(p('a', '1.02.0010')))).toBe('Verschieben 1.02.0010');
  });
});

describe('the project LV is the main LV block’s output', () => {
  it('picks the marked LV block by its report id, not the last one that ran', async () => {
    await s().startDemo();
    const first = live()[0] as Position;
    const d = s().duplicatePositions([first.key]);
    expect(d.ok).toBe(true);
    const handKey = (d.ok && d.keys[0]) as string;
    const wf = s().workflow;
    const lvBlock = wf.blocks.find((b) => b.definition === 'lv');
    const feeder = wf.connections.find((c) => c.to === lvBlock?.id && c.toPort === 'positions');
    expect(lvBlock && feeder).toBeTruthy();
    // A second LV block after the first, fed by the same generator: it ran last, it is no main LV.
    useStore.setState({
      workflow: {
        ...wf,
        blocks: [
          ...wf.blocks.map((b) => (b.id === lvBlock?.id ? { ...b, config: { ...b.config, main: true } } : b)),
          { id: 'lv-teil', definition: 'lv', config: {} },
        ],
        connections: [...wf.connections, { from: feeder?.from as string, to: 'lv-teil', fromPort: 'positions', toPort: 'positions' }],
      },
    });
    await s().generateLv();
    const report = s().runReport;
    expect(report?.ran.at(-1)).toBe('lv-teil');
    // The part LV carries no manual layer; the main one does, and it became the project's LV.
    const part = (report?.outputs.get('lv-teil')?.lv?.[0] as { positions: Position[] } | undefined)?.positions ?? [];
    expect(part.length).toBeGreaterThan(0);
    expect(part.some((p) => p.key === handKey)).toBe(false);
    expect(live().some((p) => p.key === handKey)).toBe(true);
  });
});
