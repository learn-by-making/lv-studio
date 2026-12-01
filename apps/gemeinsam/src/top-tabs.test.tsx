// @vitest-environment jsdom
import type { NavTab } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fitTabs, TopTabs, type TopTabsWords } from './top-tabs.js';

const WORDS: TopTabsWords = { row: 'Reihe', more: { sign: (n) => `${n}+`, name: (n) => `${n} mehr` }, work: { sign: '*', name: 'Arbeit' } };

function tab(label: string, extra: Partial<NavTab> = {}): NavTab {
  return {
    key: label,
    track: label,
    phase: 'grundlagen',
    label,
    projektweit: false,
    ablaufphaseId: 'p',
    groupStart: false,
    active: false,
    needsWork: false,
    state: 'wartet',
    workflows: [],
    target: { kind: 'workflow', phase: 'grundlagen', track: label, trade: null, station: null },
    ...extra,
  };
}

afterEach(cleanup);

describe('fitTabs: which tabs stand in the row', () => {
  const room = { width: 400, min: 70, gap: 2, after: 30, more: 40 };
  it('all when not measured, or when all fit at their smallest width', () => {
    expect(fitTabs(9, 0, { ...room, width: 0 })).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(fitTabs(4, 0, room)).toEqual([0, 1, 2, 3]);
  });
  it('as many as fit beside the list, at least one; the open one always among them', () => {
    // 400 − 32 (plus) − 40 (list) − 2 = 326 → four tabs of 70 and their gaps (286), not five (358)
    expect(fitTabs(8, 0, room)).toEqual([0, 1, 2, 3]);
    expect(fitTabs(8, 6, room)).toEqual([0, 1, 2, 6]);
    expect(fitTabs(8, 6, { ...room, width: 120 })).toEqual([6]);
    expect(fitTabs(8, -1, { ...room, width: 120 })).toEqual([0]);
  });
  it('counts the gap before a tab of another phase, but not before the first one shown', () => {
    // In 370 px four tabs fit beside the list (360 px); with a 9 px gap before the second and the fourth (378 px) three.
    const starts = [true, true, false, true, false, false, false, false];
    expect(fitTabs(8, 0, { ...room, width: 370 })).toEqual([0, 1, 2, 3]);
    expect(fitTabs(8, 0, { ...room, width: 370, group: 9 }, starts)).toEqual([0, 1, 2]);
    expect(fitTabs(3, 0, { ...room, width: 70 * 3 + 4 + 32 + 9 - 1, group: 9 }, [false, true, false])).toEqual([0, 1]);
    expect(fitTabs(3, 0, { ...room, width: 70 * 3 + 4 + 32 + 9, group: 9 }, [false, true, false])).toEqual([0, 1, 2]);
  });
});

describe('TopTabs: the shared row of Workflow tabs', () => {
  it('writes no class and no word of its own; the open tab is selected and current; a tab that needs work carries the sign and says so', () => {
    const chosen: string[] = [];
    const { container } = render(
      <TopTabs
        tabs={[tab('A'), tab('B', { active: true, groupStart: true }), tab('C', { needsWork: true })]}
        words={WORDS}
        onTab={(t) => chosen.push(t.label)}
        after={<button type="button">plus</button>}
      />,
    );
    expect(container.querySelectorAll('[class]')).toHaveLength(0);
    const tabs = [...container.querySelectorAll('[data-top-tab]')];
    expect(container.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Reihe');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(tabs[1]?.getAttribute('aria-current')).toBe('true');
    expect(tabs[1]?.hasAttribute('data-group-start')).toBe(true);
    expect(tabs[2]?.getAttribute('aria-label')).toBe('C: Arbeit');
    expect(tabs[2]?.querySelector('[data-top-tab-work]')?.textContent).toBe('*');
    expect(container.querySelector('[data-top-tabs-after]')?.textContent).toBe('plus');
    expect(container.querySelector('[data-top-tabs-more]')).toBeNull();
    act(() => void fireEvent.click(tabs[2] as HTMLElement));
    expect(chosen).toEqual(['C']);
    // The arrows move between the tabs.
    (tabs[0] as HTMLElement).focus();
    act(() => void fireEvent.keyDown(tabs[0] as HTMLElement, { key: 'ArrowRight' }));
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('the tabs that do not fit go into the list behind the last visible one, never the open one; Escape closes it', () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 200 });
    try {
      const chosen: string[] = [];
      const { container } = render(
        <TopTabs tabs={['A', 'B', 'C', 'D', 'E'].map((l) => tab(l, { active: l === 'E' }))} words={WORDS} onTab={(t) => chosen.push(t.label)} />,
      );
      const shown = () => [...container.querySelectorAll('[data-top-tabs-list] [data-top-tab]')].map((t) => t.textContent);
      // 200 − 44 (list, before it is drawn) − 0 = 156 → two tabs of 72; the open one E among them.
      expect(shown()).toEqual(['A', 'E']);
      const more = container.querySelector('[data-top-tabs-more-button]') as HTMLElement;
      expect(more.textContent).toBe('3+');
      expect(more.getAttribute('aria-label')).toBe('3 mehr');
      act(() => void fireEvent.click(more));
      const items = [...container.querySelectorAll('[data-top-tabs-more-list] [role="menuitem"]')];
      expect(items.map((t) => t.textContent)).toEqual(['B', 'C', 'D']);
      act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
      expect(container.querySelector('[data-top-tabs-more-list]')).toBeNull();
      expect(document.activeElement).toBe(more);
      act(() => void fireEvent.click(more));
      act(() => void fireEvent.click(container.querySelector('[data-top-tabs-more-list] [role="menuitem"]') as HTMLElement));
      expect(chosen).toEqual(['B']);
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    }
  });
});
