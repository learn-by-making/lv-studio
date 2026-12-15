// @vitest-environment jsdom
/**
 * The Baukasten's right-click menu, the Entf key and „Eigenschaften“ of several Bausteine (14 Dec 2026): the
 * menu opens at the pointer on a Baustein (chosen first), on a Workflow and on the chosen ones; an entry that cannot
 * act stays with its reason; „Löschen“ of a Workflow on the top level asks as its tab's cross does and refuses the one
 * with the only LV; Entf asks before the chosen Bausteine go, not while the graph is locked; the row of the choice is
 * gone; every word of it stays off „Workflow-Knoten“.
 */
import { GRAPH_LOCKED_REASON, type NavTarget, useGraphLock, useStack, useStore } from '@lv-studio/app-state';
import { defaultWorkflow, instanceLabel, removeWorkflowNodeProblem, WORKFLOW_IN_WORKFLOW, WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { ContextMenu, MenuItem } from '../controls/menu.js';
import { BARE } from '../controls/test-design.js';
import { setMotor } from '../motor.js';
import { TEXTS } from '../texts.js';
import { setNavigator } from './frame.js';
import { KitGraph } from './graph.js';
import { ChosenBlocksProperties } from './kit-menu.js';
import { select } from './selection.js';

const t = TEXTS.level;
let said: string[] = [];
let targets: NavTarget[] = [];
let unregister: () => void = () => undefined;

const level = () => {
  const s = useStore.getState();
  return workflowAtPath(s.workflow, s.kitPath);
};
const has = (id: string) => level().blocks.some((b) => b.id === id);
const nodeEl = (id: string) => document.querySelector(`[data-bk-ebene] > [data-node="${id}"]`) as HTMLElement;
const menuEl = () => document.querySelector<HTMLElement>('[data-menu]');
const items = () => [...(menuEl()?.querySelectorAll<HTMLElement>('[data-menu-item]') ?? [])];
const item = (id: string) => menuEl()?.querySelector<HTMLElement>(`[data-menu-item="${id}"]`) as HTMLElement;
const askEl = () => document.querySelector<HTMLElement>('[data-kit-ask]');
const plane = () => document.querySelector('[data-bk-flaeche]') as HTMLElement;

/** A press and a let go on node `id` (with Umschalt: one more chosen). */
function press(id: string, shift = false): void {
  act(() => {
    fireEvent.pointerDown(nodeEl(id), { clientX: 50, clientY: 50, button: 0, shiftKey: shift });
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50, clientY: 50 }));
  });
}
const rightClick = (id: string) => act(() => void fireEvent.contextMenu(nodeEl(id), { clientX: 120, clientY: 80 }));

/** The plain graph of a Spur of the kind `phase` (Raumliste → Flächengewerke → LV on top). */
function start(phase: string): void {
  useStore.getState().newProject();
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'menu-test' }, kitPath: [] });
  useStack.setState({ stack: { trades: [], log: [], tracks: [{ id: 't1', phase, trade: 'boden' }] } as never, activeTrack: 't1' });
}

beforeEach(() => {
  said = [];
  targets = [];
  unregister = setNavigator((z) => {
    targets.push(z);
  });
  setMotor({
    reportMessage: (x) => said.push(x),
    recalculate: async () => undefined,
    projectEnsure: () => undefined,
    openProjectFile: async () => undefined,
    lvChanged: () => undefined,
    fileQuestions: () => undefined,
  });
  useGraphLock.getState().setLocked(false);
  start('mengen');
});
afterEach(() => {
  unregister();
  cleanup();
  select(null);
  useGraphLock.getState().setLocked(false);
  useStack.setState({ stack: null, activeTrack: null });
});

const draw = (children = <KitGraph />) =>
  render(<DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>{children}</DesignFrame>);

describe('the menu of a Baustein', () => {
  it('opens at the pointer on the Baustein, chosen first, with its seven entries; Escape closes it', () => {
    draw();
    rightClick('flaechengewerke');
    const m = menuEl() as HTMLElement;
    expect(m.getAttribute('role')).toBe('menu');
    expect(m.style.left).toBe('120px');
    expect(m.style.top).toBe('80px');
    expect(nodeEl('flaechengewerke').hasAttribute('data-gewaehlt')).toBe(true);
    expect(m.querySelector('[data-menu-head]')?.textContent).toBe(instanceLabel(level().blocks.find((b) => b.id === 'flaechengewerke') as never));
    expect(items().map((i) => i.getAttribute('data-menu-item'))).toEqual(['open-page', 'open-window', 'refresh', 'hold', 'rename', 'checkpoint', 'remove']);
    expect(items().map((i) => i.textContent)).toEqual([
      t.menu.openPage,
      t.menu.openWindow,
      t.menu.refresh(TEXTS.refresh.refreshSign),
      TEXTS.refresh.freeze,
      t.menu.rename,
      t.menu.checkpointOn,
      t.menu.remove,
    ]);
    // The first entry has the focus; ↓ and ↑ move round.
    expect(document.activeElement).toBe(items()[0]);
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' }));
    expect(document.activeElement).toBe(items().at(-1));
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(items()[0]);
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
    expect(menuEl()).toBeNull();
  });

  it('a press outside closes it; the menu key and Umschalt+F10 open it on the chosen Baustein', () => {
    draw();
    rightClick('lv');
    act(() => void fireEvent.pointerDown(document.body));
    expect(menuEl()).toBeNull();
    // „LV“ stays chosen: the keys open its menu.
    act(() => void fireEvent.keyDown(plane(), { key: 'F10', shiftKey: true }));
    expect(menuEl()?.querySelector('[data-menu-head]')?.textContent).toBe(instanceLabel(level().blocks.find((b) => b.id === 'lv') as never));
    act(() => void fireEvent.keyDown(menuEl() as HTMLElement, { key: 'Escape' }));
    act(() => void fireEvent.keyDown(plane(), { key: 'ContextMenu' }));
    expect(menuEl()).not.toBeNull();
  });

  it('„Seite öffnen“ goes where `surfaceTarget` says; an entry that cannot act says why and stays', () => {
    draw();
    rightClick('lv');
    // Outside the LV track the page is the layout's own: no window of its own, with the reason.
    const inWindow = item('open-window');
    expect(inWindow.getAttribute('aria-disabled')).toBe('true');
    expect(inWindow.title).toBe(t.menu.noPageWindow);
    act(() => void fireEvent.click(inWindow));
    expect(said.at(-1)).toBe(t.menu.noPageWindow);
    expect(menuEl()).not.toBeNull();
    act(() => void fireEvent.click(item('open-page')));
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({ kind: 'workflow', phase: 'mengen', track: 't1', station: 'mengen' });
    expect(menuEl()).toBeNull();
  });

  it('„Prüfpunkt setzen“ sets the existing Prüfpunkt, the next menu offers „Prüfpunkt entfernen“', () => {
    draw();
    rightClick('flaechengewerke');
    act(() => void fireEvent.click(item('checkpoint')));
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.checkpoint).toBeTruthy();
    rightClick('flaechengewerke');
    expect(item('checkpoint').textContent).toBe(t.menu.checkpointOff);
    act(() => void fireEvent.click(item('checkpoint')));
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.checkpoint).toBeFalsy();
    // While the graph is locked: refused with the lock's reason, as in „Eigenschaften“.
    act(() => useGraphLock.getState().setLocked(true));
    rightClick('flaechengewerke');
    expect(item('checkpoint').title).toBe(GRAPH_LOCKED_REASON);
    act(() => void fireEvent.click(item('checkpoint')));
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.checkpoint).toBeFalsy();
  });

  it('„Ergebnis festhalten“ after „Aktualisieren ↻“ holds the result as „Eigenschaften“ does; the next menu offers „Festhalten lösen“', () => {
    draw();
    // Nothing to hold before a run: the store's refusal, said.
    rightClick('flaechengewerke');
    act(() => void fireEvent.click(item('hold')));
    expect(said.at(-1)).toBe(TEXTS.refresh.freezeRefused);
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.frozen).toBeFalsy();
    useStore.setState({ runReport: { ran: ['flaechengewerke'], skipped: [], cyclic: false, outputs: new Map([['flaechengewerke', { positions: [] }]]) } });
    rightClick('flaechengewerke');
    act(() => void fireEvent.click(item('hold')));
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.frozen).toBe(true);
    rightClick('flaechengewerke');
    expect(item('hold').textContent).toBe(TEXTS.refresh.release);
    // Held, ↻ says why it cannot act.
    expect(item('refresh').title).toBe(TEXTS.refresh.frozen);
    act(() => void fireEvent.click(item('hold')));
    expect(level().blocks.find((b) => b.id === 'flaechengewerke')?.frozen).toBeFalsy();
  });

  it('„Umbenennen“ asks for the name at the menu’s place; Enter takes it, „Abbrechen“ keeps the old one', () => {
    draw();
    rightClick('liste');
    act(() => void fireEvent.click(item('rename')));
    const ask = askEl() as HTMLElement;
    expect(ask.getAttribute('data-kit-ask')).toBe('rename');
    expect(ask.hasAttribute('data-kit-ask-at')).toBe(true);
    const input = ask.querySelector('input') as HTMLInputElement;
    act(() => void fireEvent.change(input, { target: { value: 'Raumbuch EG' } }));
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    expect(askEl()).toBeNull();
    expect(level().blocks.find((b) => b.id === 'liste')?.label).toBe('Raumbuch EG');
    rightClick('liste');
    act(() => void fireEvent.click(item('rename')));
    act(() => void fireEvent.click(askEl()?.querySelector('[data-kit-ask-no]') as HTMLElement));
    expect(level().blocks.find((b) => b.id === 'liste')?.label).toBe('Raumbuch EG');
  });

  it('„Löschen“ takes the Baustein out at once, as „Eigenschaften“ does; while the graph is locked it is greyed with the lock’s reason', () => {
    draw();
    act(() => useGraphLock.getState().setLocked(true));
    rightClick('liste');
    expect(item('remove').title).toBe(GRAPH_LOCKED_REASON);
    act(() => void fireEvent.click(item('remove')));
    expect(has('liste')).toBe(true);
    act(() => void fireEvent.keyDown(menuEl() as HTMLElement, { key: 'Escape' }));
    act(() => useGraphLock.getState().setLocked(false));
    rightClick('liste');
    expect(item('remove').hasAttribute('data-refused')).toBe(false);
    act(() => void fireEvent.click(item('remove')));
    expect(has('liste')).toBe(false);
  });
});

describe('the menu of a Workflow', () => {
  beforeEach(() => {
    // The LV track of a Gewerk: Raumliste on top, Flächengewerke → LV inside one Workflow.
    start('lv-erstellung');
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Mengen');
  });
  const node = () => level().blocks.find((b) => b.definition === WORKFLOW_NODE_ID)?.id as string;

  it('offers „Öffnen“, „Aufklappen“, „Umbenennen“, „Löschen“; the Workflow with the only LV may not go, with the reason of its tab', () => {
    draw();
    rightClick(node());
    expect(items().map((i) => i.textContent)).toEqual([t.menu.open, t.menu.expand, t.menu.rename, t.menu.remove]);
    const why = removeWorkflowNodeProblem(useStore.getState().workflow, node());
    expect(why).toMatch(/einzige LV/);
    expect(item('remove').title).toBe(why);
    act(() => void fireEvent.click(item('remove')));
    expect(askEl()).toBeNull();
    expect(has(node())).toBe(true);
    // „Öffnen“: as its tab, the layout's navigator opens it.
    act(() => void fireEvent.click(item('open')));
    expect(targets.at(-1)).toMatchObject({ kind: 'workflow', track: 't1', node: node(), station: null });
  });

  it('„Aufklappen“ brings its Bausteine out onto the level; greyed while the graph is locked', () => {
    draw();
    const n = node();
    act(() => useGraphLock.getState().setLocked(true));
    rightClick(n);
    expect(item('expand').title).toBe(GRAPH_LOCKED_REASON);
    act(() => void fireEvent.keyDown(menuEl() as HTMLElement, { key: 'Escape' }));
    act(() => useGraphLock.getState().setLocked(false));
    rightClick(n);
    act(() => void fireEvent.click(item('expand')));
    expect(said.at(-1)).toBe(t.expanded('Mengen'));
    expect(has('lv')).toBe(true);
    expect(has(n)).toBe(false);
  });

  it('„Löschen“ of a Workflow that may go asks the question of its tab’s cross; „Behalten“ keeps it, „Löschen“ takes it', () => {
    // A second Workflow with no LV beside „Mengen“.
    useStore.getState().kitCollapse(['liste'], 'Räume');
    const rooms = level().blocks.find((b) => b.definition === WORKFLOW_NODE_ID && instanceLabel(b) === 'Räume')?.id as string;
    draw();
    rightClick(rooms);
    act(() => void fireEvent.click(item('remove')));
    const ask = askEl() as HTMLElement;
    expect(ask.getAttribute('data-kit-ask')).toBe('remove-workflow');
    expect(ask.querySelector('[data-workflow-dialog="remove"]')?.textContent).toContain('„Räume“');
    expect(ask.textContent).toContain(TEXTS.workflowTabs.removeYes);
    act(() => void fireEvent.click([...ask.querySelectorAll('button')].find((b) => !b.hasAttribute('data-workflow-remove-yes')) as HTMLElement));
    expect(has(rooms)).toBe(true);
    rightClick(rooms);
    act(() => void fireEvent.click(item('remove')));
    act(() => void fireEvent.click(askEl()?.querySelector('[data-workflow-remove-yes]') as HTMLElement));
    expect(has(rooms)).toBe(false);
  });
});

describe('several chosen Bausteine', () => {
  it('Umschalt chooses several; their menu offers „Zu einem Workflow zusammenfassen …“ and „Löschen“; the name is asked only then, preset', () => {
    draw();
    press('flaechengewerke');
    press('lv', true);
    expect(document.querySelectorAll('[data-bk-ebene] > [data-node][data-gewaehlt]')).toHaveLength(2);
    // No row of the choice any more (14 Dec 2026).
    expect(document.querySelector('[data-auswahl]')).toBeNull();
    rightClick('lv');
    expect(menuEl()?.querySelector('[data-menu-head]')?.textContent).toBe(t.menu.chosen(2));
    expect(items().map((i) => i.textContent)).toEqual([t.menu.collapse, t.menu.remove]);
    expect(askEl()).toBeNull();
    act(() => void fireEvent.click(item('collapse')));
    const input = askEl()?.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe(t.namePreset);
    expect(screen.getByLabelText(t.nameQuestion)).toBe(input);
    act(() => void fireEvent.click(askEl()?.querySelector('[data-kit-ask-yes]') as HTMLElement));
    expect(said.at(-1)).toBe(t.collapsed(t.namePreset));
    expect(has('lv')).toBe(false);
    expect(level().blocks.some((b) => b.definition === WORKFLOW_NODE_ID)).toBe(true);
  });

  it('a right-click on a Baustein outside the choice chooses it alone first', () => {
    draw();
    press('flaechengewerke');
    press('lv', true);
    rightClick('liste');
    expect(menuEl()?.querySelector('[data-menu-head]')?.textContent).not.toBe(t.menu.chosen(2));
    expect([...document.querySelectorAll('[data-bk-ebene] > [data-node][data-gewaehlt]')].map((n) => n.getAttribute('data-node'))).toEqual(['liste']);
  });

  it('inside a Workflow „Zusammenfassen“ is greyed with the rule that a Workflow holds no Workflows', () => {
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Mengen');
    useStore.getState().kitIn(level().blocks.find((b) => b.definition === WORKFLOW_NODE_ID)?.id as string);
    draw();
    const ids = level().blocks.map((b) => b.id).filter((id) => id === 'flaechengewerke' || id === 'lv');
    press(ids[0] as string);
    press(ids[1] as string, true);
    rightClick(ids[1] as string);
    expect(item('collapse').title).toBe(WORKFLOW_IN_WORKFLOW);
  });
});

describe('Entf', () => {
  it('asks before the chosen Bausteine go: „Behalten“ keeps them, „Löschen“ takes them with their wires', () => {
    draw();
    press('flaechengewerke');
    press('lv', true);
    act(() => void fireEvent.keyDown(nodeEl('lv').querySelector('[data-kn-oeffnen]') as HTMLElement, { key: 'Delete' }));
    const ask = askEl() as HTMLElement;
    expect(ask.getAttribute('data-kit-ask')).toBe('remove');
    expect(ask.textContent).toMatch(/^2 Bausteine löschen\? 2 Kabel gehen mit\./);
    act(() => void fireEvent.click(ask.querySelector('[data-kit-ask-no]') as HTMLElement));
    expect(has('lv') && has('flaechengewerke')).toBe(true);
    act(() => void fireEvent.keyDown(plane(), { key: 'Delete' }));
    // `removeNodes` takes them at once; the run after it is the layout's.
    act(() => void fireEvent.click(askEl()?.querySelector('[data-kit-ask-yes]') as HTMLElement));
    expect(has('lv') || has('flaechengewerke')).toBe(false);
    expect(level().connections).toEqual([]);
  });

  it('does nothing in a text field and while the graph is locked (its reason is said)', () => {
    draw();
    press('liste');
    act(() => useGraphLock.getState().setLocked(true));
    act(() => void fireEvent.keyDown(plane(), { key: 'Delete' }));
    expect(askEl()).toBeNull();
    expect(said.at(-1)).toBe(GRAPH_LOCKED_REASON);
    act(() => useGraphLock.getState().setLocked(false));
    const field = document.createElement('input');
    plane().appendChild(field);
    act(() => void fireEvent.keyDown(field, { key: 'Delete' }));
    expect(askEl()).toBeNull();
    expect(has('liste')).toBe(true);
  });
});

describe('„Eigenschaften“ of several Bausteine', () => {
  it('says how many and offers „Zusammenfassen …“ and „Löschen“, each asking in place', () => {
    draw(<ChosenBlocksProperties sel={{ kind: 'blocks', track: 't1', node: null, ids: ['flaechengewerke', 'lv'] }} />);
    expect(document.querySelector('[data-properties-kind="blocks"] [data-properties-name]')?.textContent).toBe(t.chosen.name(2));
    act(() => void fireEvent.click(document.querySelector('[data-properties-blocks-remove]') as HTMLElement));
    const ask = askEl() as HTMLElement;
    expect(ask.hasAttribute('data-kit-ask-at')).toBe(false);
    act(() => void fireEvent.click(ask.querySelector('[data-kit-ask-yes]') as HTMLElement));
    expect(has('lv') || has('flaechengewerke')).toBe(false);
  });

  it('greys „Löschen“ and „Zusammenfassen …“ with the lock’s reason', () => {
    useGraphLock.getState().setLocked(true);
    draw(<ChosenBlocksProperties sel={{ kind: 'blocks', track: 't1', node: null, ids: ['flaechengewerke', 'lv'] }} />);
    for (const sel of ['[data-properties-blocks-remove]', '[data-properties-blocks-collapse]']) {
      const b = document.querySelector(sel) as HTMLButtonElement;
      expect(b.disabled).toBe(true);
    }
  });
});

describe('the shared menu (`ContextMenu`) and the words', () => {
  it('Home and End go to the ends; a press inside does not close it', () => {
    let closed = 0;
    render(
      <ContextMenu at={{ x: 5, y: 6 }} label="Probe" onClose={() => closed++}>
        <MenuItem id="a" label="a" onClick={() => undefined} />
        <MenuItem id="b" label="b" onClick={() => undefined} />
        <MenuItem id="c" label="c" refused="nein" onClick={() => undefined} />
      </ContextMenu>,
    );
    const [a, , c] = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    act(() => void fireEvent.keyDown(a as HTMLElement, { key: 'End' }));
    expect(document.activeElement).toBe(c);
    expect(c?.getAttribute('aria-description')).toBe('nein');
    act(() => void fireEvent.keyDown(c as HTMLElement, { key: 'Home' }));
    expect(document.activeElement).toBe(a);
    act(() => void fireEvent.pointerDown(a as HTMLElement));
    expect(closed).toBe(0);
  });

  it('no word of the menu, its questions or „Eigenschaften“ of several says „Workflow-Knoten“', () => {
    const words = JSON.stringify({ menu: t.menu, ask: t.ask, chosen: t.chosen, name: t.nameQuestion, removeAsk: t.ask.remove(['X'], 2) });
    expect(words).not.toContain('Workflow-Knoten');
    expect(TEXTS.node.remove).toBe('Löschen');
    expect(TEXTS.workflowTabs.remove).toBe('Workflow löschen');
  });
});
