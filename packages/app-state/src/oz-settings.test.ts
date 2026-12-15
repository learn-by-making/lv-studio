// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { DEFAULT_OZ_MASK } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';
import { workStateFrom } from './work-state.js';

const s = () => useStore.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null, ifcPerTrack: {} });
  s().newProject();
  s().setLvOptions({ mask: DEFAULT_OZ_MASK, autoNumber: false });
});

const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);

describe('OZ settings reach the edit actions', () => {
  it('„Beim Verschieben automatisch neu nummerieren" decides whether the others are renumbered', async () => {
    await s().startDemo();
    const title = live()[0]?.title as string;
    const inTitle = () => live().filter((p) => p.title === title);
    expect(s().insertPosition({ title }, { shortText: 'neu' }).ok).toBe(true);
    expect(inTitle().length).toBeGreaterThan(2);
    const first = inTitle()[0]?.key as string;
    const last = (inTitle().at(-1) as { key: string }).key;
    const ozBefore = new Map(inTitle().map((p) => [p.key, p.oz]));
    // off: the second position keeps its OZ when the last one is moved in front of it
    expect(s().movePositions([last], { title, index: 1 }).ok).toBe(true);
    const second = inTitle().find((p) => p.key !== first && p.key !== last);
    expect(second?.oz).toBe(ozBefore.get(second?.key as string));
    expect(s().undoLv().ok).toBe(true);
    // on: the title is numbered again in steps of 10
    s().setLvOptions({ autoNumber: true });
    expect(s().movePositions([last], { title, index: 1 }).ok).toBe(true);
    const numbers = inTitle().map((p) => Number(p.oz.split('.').at(-1)));
    expect(numbers).toEqual(numbers.map((_n, i) => (i + 1) * 10));
  });

  it('the mask and the setting are saved with the project; a mask that is not one reads as the default', () => {
    s().setLvOptions({ mask: { headings: [2, 2], position: 4, step: 10 }, autoNumber: true });
    const saved = workStateFrom(s());
    expect(saved.lvOptions?.autoNumber).toBe(true);
    expect(saved.lvOptions?.mask.headings).toEqual([2, 2]);
    // A mask of the format before gbn/23 is never in a file this version opens (decision 0070).
    s().setLvOptions({ mask: { lot: 1, title: 2, position: 4, step: 10 } as never });
    expect(s().lvOptions.mask).toEqual(DEFAULT_OZ_MASK);
  });

  it('the settings „Gliederung“ renumber in one undo step that takes the mask back too', async () => {
    await s().startDemo();
    const first = live()[0]?.key as string;
    const ozOf = () => live().find((p) => p.key === first)?.oz ?? '';
    const before = ozOf();
    const mask = s().lvOptions.mask;
    const r = s().setOutlineMask({ ...mask, headings: mask.headings.map((d, i) => (i === mask.headings.length - 1 ? 3 : d)), position: 5 });
    expect(r.ok).toBe(true);
    expect(s().lvOptions.mask.position).toBe(5);
    expect(ozOf().split('.').at(-1)).toHaveLength(5);
    expect(ozOf().split('.').at(-2)).toHaveLength(3);
    expect(s().project?.log.some((l) => l.text.startsWith('Gliederung eingestellt'))).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(ozOf()).toBe(before);
    expect(s().lvOptions.mask).toEqual(mask);
    expect(s().redoLv().ok).toBe(true);
    expect(s().lvOptions.mask.position).toBe(5);
    // Refused: positions in tens need two digits; nothing changes.
    const now = s().project?.positions;
    const no = s().setOutlineMask({ ...s().lvOptions.mask, position: 1 });
    expect(no).toEqual({ ok: false, grund: 'Die Position hat 1 Stelle; in Zehnerschritten zu zählen braucht sie 2.' });
    expect(s().project?.positions).toBe(now);
  });

  it('renumberLv takes 1er or 10er for the run and keeps the project step', async () => {
    await s().startDemo();
    expect(s().renumberLv({ step: 1 }).ok).toBe(true);
    expect(live()[0]?.oz.endsWith('0001')).toBe(true);
    expect(s().renumberLv({ step: 10 }).ok).toBe(true);
    expect(live()[0]?.oz.endsWith('0010')).toBe(true);
    expect(s().lvOptions.mask.step).toBe(10);
    expect(s().undoLv().ok).toBe(true);
    expect(live()[0]?.oz.endsWith('0001')).toBe(true);
  });
});
