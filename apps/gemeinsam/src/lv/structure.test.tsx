// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { DEFAULT_OZ_MASK, outlineDepth } from '@lv-studio/lv-model';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { exampleOz, maskWith, StructureEditor } from './structure.js';

/**
 * The settings „Gliederung“ of the table (GL.3): one row per level the LV has, digits and step per
 * level and for the positions, a change renumbered by the engine in one undo step, a refusal shown
 * with its reason; the sums.
 */

const s = () => useStore.getState();
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);

beforeEach(async () => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null, ifcPerTrack: {} });
  s().newProject();
  s().setLvOptions({ mask: DEFAULT_OZ_MASK, autoNumber: false });
  await s().startDemo();
});
afterEach(cleanup);

function draw() {
  render(
    <DesignFrame value={BARE}>
      <StructureEditor />
    </DesignFrame>,
  );
}

const level = (n: number) => document.querySelector(`[data-gliederung-ebene="${n}"]`) as HTMLElement;

describe('the settings „Gliederung“', () => {
  it('shows one row per level the LV has and one for the positions; no level names', () => {
    draw();
    const depth = outlineDepth(s().project as never);
    expect(depth).toBeGreaterThan(0);
    const rows = [...document.querySelectorAll('[data-gliederung-ebene]')].map((x) => x.getAttribute('data-gliederung-ebene'));
    expect(rows).toEqual([...Array.from({ length: depth }, (_x, i) => String(i + 1)), '0']);
    const text = document.querySelector('[data-gliederung-einstellung]')?.textContent ?? '';
    expect(text).toContain('Ebene 1');
    expect(text).not.toMatch(/Untertitel|Los\b|\bTitel\b/);
  });

  it('says when positions stand on different levels (NE1b.3), and only then; nothing is changed', () => {
    draw();
    expect(document.querySelector('[data-gliederung-ungleich]')).toBeNull();
    const project = s().project;
    const holding = project?.titles.filter((t) => project.positions.some((p) => p.title === t.key && !p.flags.isRemoved)) ?? [];
    expect(holding.length).toBeGreaterThan(1);
    cleanup();
    expect(s().insertTitle(0, 'EG', (holding[0] as { key: string }).key).ok).toBe(true);
    const keys = s().project?.titles.map((t) => t.key);
    draw();
    expect(document.querySelector('[data-gliederung-ungleich]')?.textContent).toMatch(/^Die Gliederung ist nicht überall gleich tief: .* Die Gliederungstiefe sollte überall gleich sein\.$/);
    expect(s().project?.titles.map((t) => t.key)).toEqual(keys);
  });

  it('more digits for the deepest level renumber the LV at once; undo takes it back with the mask', () => {
    draw();
    const depth = outlineDepth(s().project as never);
    const first = live()[0]?.key as string;
    const before = live()[0]?.oz as string;
    fireEvent.click(level(depth).querySelector('[data-gliederung-stellen="3"]') as HTMLElement);
    expect(s().lvOptions.mask.headings[depth - 1]).toBe(3);
    const now = live().find((p) => p.key === first)?.oz as string;
    expect(now.split('.').at(-2)).toHaveLength(3);
    expect(level(depth).querySelector('[data-gliederung-stellen="3"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(s().undoLv().ok).toBe(true);
    expect(live().find((p) => p.key === first)?.oz).toBe(before);
    expect(s().lvOptions.mask).toEqual(DEFAULT_OZ_MASK);
  });

  it('a change that does not fit is refused, the reason shown and nothing changed', () => {
    draw();
    const positions = s().project?.positions;
    fireEvent.click(level(0).querySelector('[data-gliederung-stellen="1"]') as HTMLElement);
    expect(s().project?.positions).toBe(positions);
    expect(document.querySelector('[data-gliederung-grund]')?.textContent).toBe('Nicht geändert: Die Position hat 1 Stelle; in Zehnerschritten zu zählen braucht sie 2.');
  });

  it('the step of the positions renumbers them; the OZ field shows the example and its places', () => {
    draw();
    fireEvent.click(level(0).querySelector('[data-gliederung-schritt="1"]') as HTMLElement);
    expect(s().lvOptions.mask.step).toBe(1);
    expect(live()[0]?.oz.endsWith('0001')).toBe(true);
    expect(document.querySelector('[data-gliederung-beispiel]')?.textContent).toBe(`${exampleOz(s().lvOptions.mask, outlineDepth(s().project as never))} · 7 von 14 Stellen`);
  });

  it('the sums: Bedarf mit GP and Zulagen in or out of the net total', () => {
    draw();
    const sums = document.querySelector('[data-gliederung-summen]') as HTMLElement;
    fireEvent.click(within(sums).getAllByRole('button', { name: 'in der Summe' })[0] as HTMLElement);
    expect(s().lvOptions.sumRule?.bedarfMitGp).toBe(true);
  });

  it('maskWith sets one level or the positions and keeps a step per level only in tens', () => {
    const m = maskWith(DEFAULT_OZ_MASK, 2, { step: 10 });
    expect(m.headingSteps).toEqual([1, 10]);
    expect('headingSteps' in maskWith(m, 2, { step: 1 })).toBe(false);
    expect(maskWith(DEFAULT_OZ_MASK, 0, { digits: 5 }).position).toBe(5);
    expect(exampleOz(m)).toBe('1.10.0010');
  });
});
