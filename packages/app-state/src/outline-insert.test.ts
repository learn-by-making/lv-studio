// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { DEFAULT_OZ_MASK, ozTitleDepth } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const s = () => useStore.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null, ifcPerTrack: {} });
  s().newProject();
  s().setLvOptions({ mask: DEFAULT_OZ_MASK, autoNumber: false });
});

describe('Titel and Untertitel from the grid', () => {
  it('a plan writes nothing; the insert is one log line and one undo step, the mask comes back with undo', async () => {
    await s().startDemo();
    const project = () => s().project as NonNullable<ReturnType<typeof s>['project']>;
    const title = project().titles.find((t) => project().positions.some((p) => p.title === t.key))?.key as string;
    const before = { titles: project().titles, positions: project().positions };
    const plan = s().planOutline({ kind: 'sub', title, name: 'Estrich' });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.mask).not.toBeNull();
    expect(plan.positions.length).toBeGreaterThan(0);
    // nothing written: LV and mask as they were
    expect(project().titles).toBe(before.titles);
    expect(ozTitleDepth(s().lvOptions.mask)).toBe(1);

    const logBefore = project().log.length;
    const r = s().insertOutline({ kind: 'sub', title, name: 'Estrich' });
    expect(r.ok).toBe(true);
    expect(project().titles.some((t) => t.key === `${title}.01` && t.name === 'Estrich')).toBe(true);
    expect(ozTitleDepth(s().lvOptions.mask)).toBe(2);
    expect(project().log.length).toBe(logBefore + 1);
    expect(project().log.some((l) => l.text.includes(`Untertitel ${title}.01 Estrich eingefügt`))).toBe(true);

    expect(s().undoLv().ok).toBe(true);
    expect(project().titles.map((t) => t.key)).toEqual(before.titles.map((t) => t.key));
    expect(project().positions.map((p) => p.oz)).toEqual(before.positions.map((p) => p.oz));
    expect(ozTitleDepth(s().lvOptions.mask)).toBe(1);

    expect(s().redoLv().ok).toBe(true);
    expect(ozTitleDepth(s().lvOptions.mask)).toBe(2);
  });

  it('a refusal says why and changes nothing', async () => {
    await s().startDemo();
    const r = s().insertOutline({ kind: 'after', title: 'gibt-es-nicht' });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.grund).toContain('gibt es in diesem LV nicht');
  });
});
