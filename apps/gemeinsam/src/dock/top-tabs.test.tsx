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
    node: null,
    phase: 'grundlagen',
    label,
    trackLabel: label,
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
      // jsdom keeps clientWidth on Element: without an own one before, take ours away again.
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  });
});

describe('TopTabs: a cross right of the name, as a browser tab', () => {
  const words: TopTabsWords = { ...WORDS, close: (label) => `${label} weg` };
  const nodeTab = (label: string, extra: Partial<NavTab> = {}) => tab(label, { node: `wf-${label}`, ...extra });

  function draw(tabs: NavTab[], problems: Record<string, string> = {}) {
    const chosen: string[] = [];
    const closed: string[] = [];
    const view = render(
      <TopTabs
        tabs={tabs}
        words={words}
        onTab={(t) => chosen.push(t.label)}
        close={{
          sign: <svg data-sign="" />,
          crossOf: (t) => (t.node ? { problem: problems[t.label] ?? null } : null),
          onClose: (t) => closed.push(t.label),
        }}
      />,
    );
    const tabOf = (label: string) => [...view.container.querySelectorAll<HTMLElement>('[data-top-tabs-list] [data-top-tab]')].find((t) => t.querySelector('[data-top-tab-label]')?.textContent === label) as HTMLElement;
    const crossOf = (label: string) => tabOf(label).querySelector<HTMLButtonElement>('[data-top-tab-close]');
    return { ...view, chosen, closed, tabOf, crossOf };
  }

  it('a tab of a Workflow node has a cross after its name and the sign of work; a tab without a node has none; no class of its own', () => {
    const { container, tabOf, crossOf } = draw([tab('Grundlagen'), nodeTab('Mengen', { needsWork: true }), nodeTab('LV', { active: true })]);
    expect(container.querySelectorAll('[class]')).toHaveLength(0);
    expect(crossOf('Grundlagen')).toBeNull();
    const cross = crossOf('Mengen') as HTMLButtonElement;
    // right of the name, after the sign of work; the layout's sign inside
    expect([...tabOf('Mengen').children].map((c) => [...c.attributes].map((a) => a.name).find((n) => n.startsWith('data-top-tab')))).toEqual([
      'data-top-tab-label',
      'data-top-tab-work',
      'data-top-tab-close',
    ]);
    expect(cross.querySelector('[data-sign]')).not.toBeNull();
    // its name and tooltip are the layout's words; it is no tab stop
    expect(cross.getAttribute('aria-label')).toBe('Mengen weg');
    expect(cross.title).toBe('Mengen weg');
    expect(cross.tabIndex).toBe(-1);
    expect(cross.disabled).toBe(false);
    expect(cross.hasAttribute('aria-description')).toBe(false);
    // a tab is no button (a button may not hold a button), and still a tab
    expect(tabOf('Mengen').tagName).toBe('DIV');
    expect(tabOf('Mengen').getAttribute('role')).toBe('tab');
    // the tab's name stays its label: the cross adds no word to it
    expect(tabOf('LV').textContent).toBe('LV');
  });

  it('a press on the cross asks the layout and does not choose the tab; a press on the tab chooses it', () => {
    const { chosen, closed, tabOf, crossOf } = draw([nodeTab('A', { active: true }), nodeTab('B')]);
    act(() => void fireEvent.click(crossOf('B') as HTMLElement));
    expect(closed).toEqual(['B']);
    expect(chosen).toEqual([]);
    act(() => void fireEvent.click(tabOf('B')));
    expect(chosen).toEqual(['B']);
    expect(closed).toEqual(['B']);
  });

  it('a cross that may not act is disabled with the reason as its tooltip and description, and does nothing', () => {
    const why = '„LV“ stellt das einzige LV dieses Gewerks zusammen.';
    const { chosen, closed, tabOf, crossOf } = draw([nodeTab('LV', { active: true }), nodeTab('B')], { LV: why });
    const cross = crossOf('LV') as HTMLButtonElement;
    expect(cross.disabled).toBe(true);
    expect(cross.title).toBe(why);
    expect(cross.getAttribute('aria-description')).toBe(why);
    expect(cross.getAttribute('aria-label')).toBe('LV weg');
    act(() => void fireEvent.click(cross));
    tabOf('LV').focus();
    act(() => void fireEvent.keyDown(tabOf('LV'), { key: 'Delete' }));
    expect(closed).toEqual([]);
    expect(chosen).toEqual([]);
  });

  it('keys: Delete on a focused tab does what its cross does, Enter and Space choose, the arrows still move', () => {
    const { chosen, closed, tabOf } = draw([tab('Grundlagen', { active: true }), nodeTab('A'), nodeTab('B')]);
    tabOf('A').focus();
    act(() => void fireEvent.keyDown(tabOf('A'), { key: 'Delete' }));
    expect(closed).toEqual(['A']);
    // a tab without a cross: Delete does nothing
    act(() => void fireEvent.keyDown(tabOf('Grundlagen'), { key: 'Delete' }));
    expect(closed).toEqual(['A']);
    act(() => void fireEvent.keyDown(tabOf('A'), { key: 'Enter' }));
    act(() => void fireEvent.keyDown(tabOf('B'), { key: ' ' }));
    expect(chosen).toEqual(['A', 'B']);
    act(() => void fireEvent.keyDown(tabOf('A'), { key: 'ArrowRight' }));
    expect(document.activeElement).toBe(tabOf('B'));
  });

  it('the rows of the list behind the last tab have no cross', () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 200 });
    try {
      const { container } = draw(['A', 'B', 'C', 'D', 'E'].map((l) => nodeTab(l, { active: l === 'A' })));
      act(() => void fireEvent.click(container.querySelector('[data-top-tabs-more-button]') as HTMLElement));
      const rows = [...container.querySelectorAll('[data-top-tabs-more-list] [role="menuitem"]')];
      expect(rows.length).toBeGreaterThan(0);
      expect(container.querySelector('[data-top-tabs-more-list] [data-top-tab-close]')).toBeNull();
      expect(container.querySelectorAll('[data-top-tabs-list] [data-top-tab-close]').length).toBe(container.querySelectorAll('[data-top-tabs-list] [data-top-tab]').length);
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
      // jsdom keeps clientWidth on Element: without an own one before, take ours away again.
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  });
});

describe('fitTabs: a tab with a cross is wider by it', () => {
  const room = { width: 400, min: 70, gap: 2, after: 30, more: 40, close: 16 };
  it('counts the cross only for the tabs that have one', () => {
    // 400 − 32 (plus) − 40 (list) − 2 = 326: four tabs of 70 (286); with a cross on each 86 + 2: three (262), not four (350).
    expect(fitTabs(8, 0, room)).toEqual([0, 1, 2, 3]);
    expect(fitTabs(8, 0, room, [], [true, true, true, true, true, true, true, true])).toEqual([0, 1, 2]);
    expect(fitTabs(8, 0, room, [], [false, false, false, true])).toEqual([0, 1, 2, 3]);
    // all fit at their smallest width, crosses counted: 3 × 86 + 4 + 32 = 294; one px less, two beside the list
    expect(fitTabs(3, 0, { ...room, width: 294 }, [], [true, true, true])).toEqual([0, 1, 2]);
    expect(fitTabs(3, 0, { ...room, width: 293 }, [], [true, true, true])).toEqual([0, 1]);
  });
});
