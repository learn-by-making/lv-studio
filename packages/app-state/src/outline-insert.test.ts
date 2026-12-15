// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { DEFAULT_OZ_MASK, emptyProject, outlineProblems, ozDepth, type Position, type Project } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const s = () => useStore.getState();
const project = () => s().project as Project;

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null, ifcPerTrack: {} });
  s().newProject();
  s().setLvOptions({ mask: DEFAULT_OZ_MASK, autoNumber: false });
});

function pos(key: string, oz: string): Position {
  return {
    key,
    oz,
    title: oz.split('.').slice(0, -1).join('.'),
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  };
}

/** A fictional LV: 1 › 1.01 (a, b), 1.02 (d); 2 › 2.01 (e); a text at the start and one in 1 after 1.01. */
function load(): void {
  useStore.setState({
    project: {
      ...emptyProject('Gliederung'),
      titles: [
        { key: '1', name: 'Haus A' },
        { key: '1.01', name: 'Boden' },
        { key: '1.02', name: 'Maler' },
        { key: '2', name: 'Haus B' },
        { key: '2.01', name: 'Boden' },
      ],
      positions: [pos('a', '1.01.0010'), pos('b', '1.01.0020'), pos('d', '1.02.0010'), pos('e', '2.01.0010')],
      outlineTexts: [
        { id: 't0', slot: 0, text: 'Vorbemerkungen' },
        { id: 't1', parent: '1', slot: 1, text: 'nach Boden' },
      ],
    },
  });
}

describe('Gliederungspunkte inserted from the grid', () => {
  it('a plan writes nothing; the insert is one log line and one undo step, the mask comes back with undo', async () => {
    await s().startDemo();
    const title = project().titles.find((t) => project().positions.some((p) => p.title === t.key))?.key as string;
    const before = { titles: project().titles, positions: project().positions };
    const plan = s().planOutline({ kind: 'sub', title, name: 'Estrich' });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.mask).not.toBeNull();
    expect(plan.positions.length).toBeGreaterThan(0);
    // nothing written: LV and mask as they were
    expect(project().titles).toBe(before.titles);
    expect(ozDepth(s().lvOptions.mask)).toBe(2);

    const logBefore = project().log.length;
    const r = s().insertOutline({ kind: 'sub', title, name: 'Estrich' });
    expect(r.ok).toBe(true);
    expect(project().titles.some((t) => t.key === `${title}.01` && t.name === 'Estrich')).toBe(true);
    // every position of the Gliederungspunkt moved in
    expect(project().positions.filter((p) => p.title === title)).toEqual([]);
    expect(ozDepth(s().lvOptions.mask)).toBe(3);
    expect(project().log.length).toBe(logBefore + 1);
    expect(project().log.some((l) => l.text.startsWith(`Gliederungspunkt ${title}.01 Estrich eingefügt;`) && l.text.includes('OZ-Maske um Ebene 3 erweitert'))).toBe(true);

    expect(s().undoLv().ok).toBe(true);
    expect(project().titles.map((t) => t.key)).toEqual(before.titles.map((t) => t.key));
    expect(project().positions.map((p) => p.oz)).toEqual(before.positions.map((p) => p.oz));
    expect(ozDepth(s().lvOptions.mask)).toBe(2);

    expect(s().redoLv().ok).toBe(true);
    expect(ozDepth(s().lvOptions.mask)).toBe(3);
  });

  it('a refusal says why and changes nothing', async () => {
    await s().startDemo();
    const r = s().insertOutline({ kind: 'after', title: 'gibt-es-nicht' });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.grund).toBe('Gliederungspunkt gibt-es-nicht gibt es in diesem LV nicht.');
  });

  it('insertTitle below a Gliederungspunkt with positions takes them and widens the mask; the texts beside stay where they were', () => {
    load();
    const r = s().insertTitle(0, 'Wand', '1.01');
    expect(r.ok && r.keys).toEqual(['1.01.01']);
    expect(project().positions.find((p) => p.key === 'a')?.oz).toBe('1.01.01.0010');
    expect(ozDepth(s().lvOptions.mask)).toBe(3);
    const top = s().insertTitle(0, 'Vorab', null);
    expect(top.ok && top.keys).toEqual(['1']);
    expect(project().outlineTexts).toEqual([
      { id: 't0', slot: 0, text: 'Vorbemerkungen' },
      { id: 't1', parent: '2', slot: 1, text: 'nach Boden' },
    ]);
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(project())).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });
});

describe('moving in the outline (drag and drop)', () => {
  it('the plan writes nothing; the move is one log line and one undo step, texts and the mask included', () => {
    load();
    const before = project();
    const plan = s().planOutlineMove({ kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.mask?.headings).toEqual([1, 2, 2]);
    expect(project()).toBe(before);

    const r = s().moveInOutline({ kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' });
    expect(r.ok && r.keys).toEqual(['1.03']);
    expect(project().titles.map((t) => t.key)).toEqual(['1', '1.01', '1.02', '1.03', '1.03.01']);
    expect(project().positions.find((p) => p.key === 'e')?.oz).toBe('1.03.01.0010');
    expect(ozDepth(s().lvOptions.mask)).toBe(3);
    expect(project().history.undo.length).toBe(before.history.undo.length + 1);
    expect(project().log.at(-1)?.text).toContain('Gliederungspunkt 2 Haus B verschoben, jetzt 1.03 auf Ebene 2');

    expect(s().undoLv().ok).toBe(true);
    expect(project().titles).toEqual(before.titles);
    expect(project().positions.map((p) => [p.key, p.oz])).toEqual(before.positions.map((p) => [p.key, p.oz]));
    expect(project().outlineTexts).toEqual(before.outlineTexts);
    expect(ozDepth(s().lvOptions.mask)).toBe(2);
  });

  it('positions: moved into another Gliederungspunkt, or refused with the reason and nothing changed', () => {
    load();
    const r = s().moveInOutline({ kind: 'positionen', keys: ['a'] }, { kind: 'after', position: 'd' });
    expect(r.ok && r.keys).toEqual(['a']);
    expect(project().positions.find((p) => p.key === 'a')?.oz).toBe('1.02.0020');
    const before = project();
    const no = s().moveInOutline({ kind: 'positionen', keys: ['b'] }, { kind: 'into', title: '1' });
    expect(no.ok ? '' : no.grund).toContain('Gliederungspunkt 1 hält Gliederungspunkte und nimmt keine Positionen auf');
    expect(project()).toBe(before);
  });

  it('moveTitle goes the same way: across levels, the texts it leaves stay', () => {
    load();
    expect(s().moveTitle('1.01', 0, null).ok).toBe(true);
    expect(project().titles.map((t) => `${t.key} ${t.name}`)).toEqual(['1 Boden', '2 Haus A', '2.01 Maler', '3 Haus B', '3.01 Boden']);
    expect(project().positions.find((p) => p.key === 'a')?.oz).toBe('1.0010');
    expect(project().outlineTexts).toEqual([
      { id: 't0', slot: 0, text: 'Vorbemerkungen' },
      { id: 't1', parent: '2', slot: 0, text: 'nach Boden' },
    ]);
    const no = s().moveTitle('3', 0, '2.01');
    expect(no.ok ? '' : no.grund).toContain('Gliederungspunkt 2.01 hält Positionen');
  });
});
