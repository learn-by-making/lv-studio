// @vitest-environment jsdom
/**
 * The navigation of the window „Workflow“: the Bausteine of the open Workflow in the order of the run
 * („Ablauf“, the default) or under the words of their Arten („Art“), the sign of the Art before each
 * name; at half width, sorted by Art, each Art folds to one button with its count, the current
 * Baustein named, and a click opens its Bausteine as a small list.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { openPreviewsNow } from './file-preview.js';
import { navigate, setNavigator } from './frame.js';
import { type StateGroup, STATE_GROUPS, shownGroups, TabStrip, type TabStripView, type TabStripWords } from './tab-strip.js';
import { type BlockRole, definitionOf, executionOrder, INPUT_NODE_ID, innerWorkflow, OUTPUT_NODE_ID, ROLE_NAME, ROLE_ORDER, roleOf } from '@lv-studio/workflow';
import { BARE } from '../controls/test-design.js';
import { showLvGrid, standAt, useStationModel } from './workflow-tabs.js';
import { attachBlock, setMotor } from '../motor.js';
import { select, selectionNow } from './selection.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const WORDS: TabStripWords = {
  workflows: 'Workflows',
  stations: 'Stationen',
  noWorkflows: 'keine',
  noStations: 'leer',
  workflowWithoutStations: 'ohne Stationen',
  outside: 'Ohne Workflow',
  stateGroups: { fehler: 'Fehler', pruefen: 'zu prüfen', veraltet: 'nicht aktuell', offen: 'offen', fertig: 'fertig', geplant: 'geplant' },
};

let unregister: () => void = () => undefined;
let model: ReturnType<typeof useStationModel> = null;
/** The targets the navigation was asked for, in order. */
let asked: NavTarget[] = [];

/** Reads the station model the strip reads, for the expectations. */
function Probe() {
  model = useStationModel();
  return null;
}

const draw = (narrow = false, view: TabStripView = 'ablauf') =>
  render(
    <DesignFrame value={BARE}>
      <TabStrip words={WORDS} narrow={narrow} view={view} />
      <Probe />
    </DesignFrame>,
  );

beforeEach(async () => {
  localStorage.clear();
  asked = [];
  unregister = setNavigator((target: NavTarget) => {
    asked.push(target);
    if (target.kind === 'workflow') standAt(target);
  });
  await loadExample('lindenhof', FILES);
  // The workflow of the main LV: its stations reach over several groups.
  showLvGrid();
});
afterEach(() => {
  unregister();
  cleanup();
});

/** The open Workflow node's graph. */
function openInside() {
  const node = useStack.getState().activeNode;
  const block = useStore.getState().workflow.blocks.find((b) => b.id === node);
  const inside = block ? innerWorkflow(block) : null;
  if (!inside) throw new Error('kein offener Workflow');
  return inside;
}

/** The ids of the open Workflow node's blocks in the order of the run, IN and OUT included (NE3: as the Baukasten and the Fahrplan). */
function runOrderOfOpen(): string[] {
  return (executionOrder(openInside()) ?? []).map((b) => b.id);
}

/** IN and OUT of the open Workflow. */
function boundariesOfOpen(): string[] {
  return openInside()
    .blocks.filter((b) => b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID)
    .map((b) => b.id);
}

/** The Art of a block of the open Workflow, as the window has it. */
function roleOfOpen(id: string): BlockRole {
  const b = openInside().blocks.find((x) => x.id === id);
  return (b ? roleOf(definitionOf(b) ?? b.definition) : undefined) ?? 'uebersetzer';
}

/** The Arten the window shows for the open Workflow, in their order, each with its ids in the order of the run. */
function artenOfOpen(): { role: BlockRole; ids: string[] }[] {
  const run = runOrderOfOpen();
  return ROLE_ORDER.map((role) => ({ role, ids: run.filter((id) => roleOfOpen(id) === role) })).filter((g) => g.ids.length > 0);
}

/** Every drawn Baustein carries the sign of its Art, named by the Art's word, before its name. */
function expectSigns() {
  for (const b of document.querySelectorAll('[data-lv-station]')) {
    const sign = b.firstElementChild;
    const role = roleOfOpen(b.getAttribute('data-lv-station') ?? '');
    expect(sign?.getAttribute('data-art-sign')).toBe(role);
    expect(sign?.getAttribute('aria-label')).toBe(ROLE_NAME[role]);
    expect(b.getAttribute('aria-label')).toMatch(/: \S/);
  }
}

describe('sorted by „Ablauf“ (the default): the order of the run', () => {
  it('one row: the Bausteine of the open Workflow in the order of executionOrder(), each with the sign of its Art; no group words', () => {
    draw();
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    expect(document.querySelector('[data-tab-strip]')?.getAttribute('data-tab-view')).toBe('ablauf');
    const run = document.querySelector('[data-tab-row="stations"] > [data-station-run]') as HTMLElement;
    expect(run.getAttribute('role')).toBe('tablist');
    const ids = [...run.querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'));
    expect(ids).toEqual(runOrderOfOpen());
    expect(ids.filter((id) => !boundariesOfOpen().includes(id ?? ''))).toEqual(m.stations.map((s) => s.id));
    expect(boundariesOfOpen().length).toBeGreaterThan(0);
    expect(document.querySelector('[data-station-group], [data-station-group-name]')).toBeNull();
    expectSigns();
    // The current Baustein is selected.
    expect(document.querySelector(`[data-lv-station="${model?.entry?.id}"]`)?.getAttribute('aria-selected')).toBe('true');
  });

  it('half width keeps the one list in the order of the run', () => {
    draw(true);
    expect([...document.querySelectorAll('[data-station-run] [data-lv-station]')].map((b) => b.getAttribute('data-lv-station'))).toEqual(runOrderOfOpen());
    expect(document.querySelector('[data-station-group-button]')).toBeNull();
  });
});

describe('sorted by „Art“', () => {
  it('one row: each Art’s word before its Bausteine, the Arten in their order, the run order inside; empty Arten left out', () => {
    draw(false, 'art');
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const groups = artenOfOpen();
    expect(groups.length).toBeGreaterThan(1);
    // The model's Arten, IN and OUT under the Strukturbausteine (NE3).
    expect(groups.map((g) => g.role)).toEqual(ROLE_ORDER.filter((r) => shownGroups(m).some((b) => b.role === r) || r === 'struktur'));
    const drawn = [...document.querySelectorAll('[data-tab-row="stations"] > [data-station-group]')];
    expect(drawn.map((g) => g.getAttribute('data-station-group'))).toEqual(groups.map((b) => b.role));
    drawn.forEach((g, i) => {
      const bucket = groups[i];
      if (!bucket) throw new Error('Art fehlt');
      // The word first, then the Bausteine of exactly this Art, in the order of the run.
      expect(g.firstElementChild?.hasAttribute('data-station-group-name')).toBe(true);
      expect(g.firstElementChild?.textContent).toBe(ROLE_NAME[bucket.role]);
      expect(g.getAttribute('role')).toBe('tablist');
      expect(g.getAttribute('aria-label')).toBe(ROLE_NAME[bucket.role]);
      const ids = [...g.querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station') ?? '');
      expect(ids).toEqual(bucket.ids);
    });
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(m.stations.length + boundariesOfOpen().length);
    expectSigns();
    expect(document.querySelector(`[data-lv-station="${model?.entry?.id}"]`)?.getAttribute('aria-selected')).toBe('true');
  });

  it('half width: one button per Art with its count, the current Baustein named; a click opens the Art’s Bausteine, Escape closes', () => {
    draw(true, 'art');
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const groups = artenOfOpen();
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(0);
    const buttons = [...document.querySelectorAll('[data-station-group-button]')];
    expect(buttons.map((b) => b.querySelector('[data-station-group-count]')?.textContent)).toEqual(groups.map((b) => String(b.ids.length)));
    const current = model?.entry;
    if (!current) throw new Error('keine Station');
    const here = document.querySelector('[data-station-group][data-current]') as HTMLElement;
    expect(here.querySelector('[data-station-group-current]')?.textContent).toBe(current.label);
    const other = buttons.find((b) => b.closest('[data-station-group]') !== here) as HTMLElement;
    act(() => void fireEvent.click(other));
    expect(other.getAttribute('aria-expanded')).toBe('true');
    const key = other.getAttribute('data-station-group-button');
    const list = document.querySelector(`[data-station-group-list="${key}"]`) as HTMLElement;
    expect(list.querySelectorAll('[data-lv-station]').length).toBe(groups.find((b) => b.role === key)?.ids.length);
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(document.querySelector('[data-station-group-list]')).toBeNull();
  });
});

describe('sorted by „Zustand“ (NE16.8, Q49, Q51)', () => {
  it('what needs the planner first: Fehler, zu prüfen, nicht aktuell, offen, fertig; each state’s word before its Bausteine, the run order inside, the state beside each name', () => {
    draw(false, 'zustand');
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    expect(document.querySelector('[data-tab-strip]')?.getAttribute('data-tab-view')).toBe('zustand');
    const drawn = [...document.querySelectorAll('[data-tab-row="stations"] > [data-station-group]')];
    const keys = drawn.map((g) => g.getAttribute('data-station-group') ?? '');
    const order = STATE_GROUPS.map((g) => g.key as string);
    expect(keys.length).toBeGreaterThan(0);
    expect([...keys].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(keys);
    const run = runOrderOfOpen();
    let total = 0;
    for (const g of drawn) {
      const key = g.getAttribute('data-station-group') as StateGroup;
      expect(g.firstElementChild?.textContent).toBe(WORDS.stateGroups[key]);
      const group = STATE_GROUPS.find((x) => x.key === key);
      const tabs = [...g.querySelectorAll('[data-lv-station]')];
      for (const t of tabs) {
        // The state is the block's `nodeState()` (the model's), and its word stands beside the name: never colour alone.
        expect(group?.stages).toContain(t.getAttribute('data-state'));
        expect(t.querySelector('[data-tab-state]')?.textContent).toBeTruthy();
      }
      const ids = tabs.map((t) => t.getAttribute('data-lv-station') ?? '');
      expect(ids).toEqual(run.filter((id) => ids.includes(id)));
      total += ids.length;
    }
    expect(total).toBe(m.stations.length + boundariesOfOpen().length);
    expectSigns();
  });

  it('the groups follow the states: a block whose state changes moves to its group', () => {
    const m = () => model?.model;
    draw(false, 'zustand');
    const first = m()?.stations.find((s) => s.state.stage === 'gut');
    if (!first) throw new Error('kein fertiger Baustein');
    expect(document.querySelector(`[data-station-group="fertig"] [data-lv-station="${first.id}"]`)).not.toBeNull();
    // A changed setting makes it „nicht aktuell“.
    act(() => useStore.getState().setBlockConfig(first.id, { ...((openInside().blocks.find((b) => b.id === first.id)?.config ?? {}) as object), probe: 1 }));
    const stage = m()?.stations.find((s) => s.id === first.id)?.state.stage;
    expect(stage).toBe('veraltet');
    expect(document.querySelector(`[data-station-group="fertig"] [data-lv-station="${first.id}"]`)).toBeNull();
    const group = STATE_GROUPS.find((g) => g.stages.includes(stage as never))?.key;
    expect(document.querySelector(`[data-station-group="${group}"] [data-lv-station="${first.id}"]`)).not.toBeNull();
  });
});

describe('the vertical list (the window „Workflow“ at a side)', () => {
  const drawColumn = (onWorkflow?: (node: string | null) => void, view: TabStripView = 'ablauf') =>
    render(
      <DesignFrame value={BARE}>
        <TabStrip words={WORDS} orientation="column" view={view} {...(onWorkflow ? { onWorkflow: (w) => onWorkflow(w.node) } : {})} />
        <Probe />
      </DesignFrame>,
    );

  it('the nodes in their order, the open one unfolded with its Bausteine in the order of the run; the others closed', () => {
    drawColumn();
    const run = document.querySelector('[data-workflow-item][data-open] [data-tab-row="stations"] > [data-station-run]');
    expect(run?.getAttribute('aria-orientation')).toBe('vertical');
    expect([...(run?.querySelectorAll('[data-lv-station]') ?? [])].map((b) => b.getAttribute('data-lv-station'))).toEqual(runOrderOfOpen());
    expectSigns();
  });

  it('sorted by Art: only the open Workflow, by its name, unfolded with its Bausteine under the words of their Arten (NF1: the tabs switch)', () => {
    drawColumn(undefined, 'art');
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const items = [...document.querySelectorAll('[data-tab-orientation="column"] > [data-workflow-item]')];
    expect(items).toHaveLength(1);
    const node = useStack.getState().activeNode;
    expect(items[0]?.getAttribute('data-workflow-item')).toBe(node);
    expect(items[0]?.querySelector('[data-tab-label]')?.textContent).toBe(useStore.getState().workflow.blocks.find((b) => b.id === node)?.label);
    const open = items.filter((i) => i.hasAttribute('data-open'));
    expect(open).toHaveLength(1);
    const head = open[0]?.querySelector('[data-workflow-tab]');
    expect(head?.getAttribute('aria-current')).toBe('true');
    expect(head?.getAttribute('aria-expanded')).toBe('true');
    // Its Bausteine, by Art, each Art named first; nothing under the closed ones.
    const groups = artenOfOpen();
    const drawn = [...(open[0]?.querySelectorAll('[data-tab-row="stations"] > [data-station-group]') ?? [])];
    expect(drawn.map((g) => g.getAttribute('data-station-group'))).toEqual(groups.map((b) => b.role));
    for (const g of drawn) {
      expect(g.firstElementChild?.hasAttribute('data-station-group-name')).toBe(true);
      expect(g.getAttribute('aria-orientation')).toBe('vertical');
    }
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(m.stations.length + boundariesOfOpen().length);
    for (const i of items.filter((x) => !x.hasAttribute('data-open'))) {
      expect(i.querySelector('[data-lv-station]')).toBeNull();
      expect(i.querySelector('[data-workflow-tab]')?.getAttribute('aria-expanded')).toBe('false');
    }
    // The full name is said on pointing (the layout cuts a long one).
    for (const b of document.querySelectorAll('[data-workflow-tab]')) expect(b.getAttribute('title')).toBe(b.querySelector('[data-tab-label]')?.textContent);
    for (const b of document.querySelectorAll('[data-lv-station]')) expect(b.getAttribute('title')).toMatch(/: \S/);
  });

  it('a click on the Workflow’s name goes to the layout’s `onWorkflow` when it gives one; without, it chooses the Workflow and opens nothing', () => {
    const chosen: (string | null)[] = [];
    drawColumn((n) => chosen.push(n));
    const name = document.querySelector('[data-workflow-item] [data-workflow-tab]') as HTMLElement;
    act(() => void fireEvent.click(name));
    expect(chosen).toEqual([name.getAttribute('data-workflow-tab')]);
    cleanup();
    drawColumn();
    const before = asked.length;
    act(() => void fireEvent.click(document.querySelector('[data-workflow-item] [data-workflow-tab]') as HTMLElement));
    expect(asked.length).toBe(before);
    expect(selectionNow()).toMatchObject({ kind: 'workflow', node: useStack.getState().activeNode });
  });

  it('one level up: every Workflow of the VE, none unfolded; a click only chooses one, it opens nothing (NF1)', () => {
    act(() => useStore.getState().kitJump([]));
    drawColumn();
    const items = [...document.querySelectorAll('[data-tab-orientation="column"] > [data-workflow-item]')];
    const nodes = useStore.getState().workflow.blocks.filter((b) => innerWorkflow(b));
    expect(items).toHaveLength(nodes.length);
    expect(document.querySelector('[data-workflow-item][data-open]')).toBeNull();
    const open = useStack.getState().activeNode;
    const other = items.find((i) => i.getAttribute('data-workflow-item') !== open)?.querySelector('[data-workflow-tab]') as HTMLElement;
    const before = asked.length;
    act(() => void fireEvent.click(other));
    expect(asked.length).toBe(before);
    expect(useStack.getState().activeNode).toBe(open);
    expect(selectionNow()).toMatchObject({ kind: 'workflow', node: other.getAttribute('data-workflow-tab') });
  });

  it('IN and OUT: a click lists their files right under the row, never the Baukasten; a name opens the preview (NF1)', () => {
    drawColumn();
    const [input] = boundariesOfOpen();
    const row = document.querySelector(`[data-lv-station="${input}"]`) as HTMLElement;
    const before = asked.length;
    act(() => void fireEvent.click(row));
    expect(asked.length).toBe(before);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const list = row.nextElementSibling as HTMLElement;
    expect(list.getAttribute('data-boundary-files')).toBe(input);
    expect(list.getAttribute('data-boundary-place')).toBe('fenster');
    expect(selectionNow()).toMatchObject({ kind: 'block', id: input });
    expect((selectionNow() as { view?: string }).view).toBeUndefined();
    const file = list.querySelector('[data-boundary-file]') as HTMLElement | null;
    if (file) {
      act(() => void fireEvent.click(file));
      expect(openPreviewsNow().map((f) => f.name)).toContain(file.textContent);
    } else expect(list.querySelector('[data-boundary-files-none]')).not.toBeNull();
    act(() => void fireEvent.click(row));
    expect(document.querySelector('[data-boundary-files]')).toBeNull();
  });
});

describe('„Ohne Workflow“ (NB1.2): a block inserted on the top level', () => {
  beforeEach(async () => {
    // „Baustein einfügen“ while the Baukasten stands on the top level, beside the Workflow nodes.
    setMotor({
      reportMessage: () => undefined,
      recalculate: async () => undefined,
      projectEnsure: () => undefined,
      openProjectFile: async () => undefined,
      lvChanged: () => undefined,
      fileQuestions: () => undefined,
    });
    useStore.getState().kitJump([]);
    const problem = await attachBlock('mengencheck');
    expect(problem).toBeNull();
  });

  const outsideId = () => useStore.getState().workflow.blocks.find((b) => b.definition === 'mengencheck')?.id ?? '';

  it('stands in a group of its own after the Workflows, in both sortings of the column', () => {
    for (const view of ['ablauf', 'art'] as const) {
      const { unmount } = render(
        <DesignFrame value={BARE}>
          <TabStrip words={WORDS} orientation="column" view={view} />
        </DesignFrame>,
      );
      const group = document.querySelector('[data-tab-strip] > [data-workflow-outside]');
      expect(group, view).not.toBeNull();
      expect(group?.getAttribute('aria-label')).toBe('Ohne Workflow');
      expect(group?.firstElementChild?.textContent).toBe('Ohne Workflow');
      expect([...(group?.querySelectorAll('[data-outside-block]') ?? [])].map((b) => b.getAttribute('data-outside-block'))).toEqual([outsideId()]);
      // It is no block of a Workflow node.
      expect(document.querySelector(`[data-lv-station="${outsideId()}"]`)).toBeNull();
      unmount();
    }
  });

  it('in two rows too, after the blocks of the open Workflow', () => {
    draw();
    expect(document.querySelector('[data-tab-strip] > [data-workflow-outside][data-tab-row="outside"] [data-outside-block]')).not.toBeNull();
  });

  it('a click chooses the block for „Eigenschaften“ and marks it current; it never opens the Baukasten (NF2)', () => {
    const shown: string[] = [];
    render(
      <DesignFrame value={BARE}>
        <TabStrip words={WORDS} orientation="column" onBlock={(id) => shown.push(id)} />
      </DesignFrame>,
    );
    const before = asked.length;
    const node = useStack.getState().activeNode;
    const button = document.querySelector('[data-outside-block]') as HTMLElement;
    act(() => void fireEvent.click(button));
    // No navigation, no jump of the Baukasten: the open tab stays.
    expect(asked.length).toBe(before);
    expect(useStack.getState().activeNode).toBe(node);
    expect(selectionNow()).toMatchObject({ kind: 'block', node: null, id: outsideId(), reportId: outsideId(), view: 'kit' });
    expect(shown).toEqual([outsideId()]);
    expect(document.querySelector('[data-outside-block]')?.getAttribute('aria-current')).toBe('true');
  });

  it('after the click no Workflow is unfolded and only the clicked block is current, in every view; a Workflow unfolds again (NB1.6)', () => {
    for (const [view, orientation] of [
      ['ablauf', 'column'],
      ['ablauf', 'row'],
      ['art', 'column'],
      ['art', 'row'],
    ] as const) {
      // The block chosen in the round before is no longer chosen: the LV grid's own station is.
      select(null);
      showLvGrid();
      const { unmount } = render(
        <DesignFrame value={BARE}>
          <TabStrip words={WORDS} orientation={orientation} view={view} />
        </DesignFrame>,
      );
      const where = `${view} ${orientation}`;
      // Before: the Workflow of the main LV is unfolded and its LVZ current.
      expect(document.querySelector('[data-lv-station][aria-current="true"]'), where).not.toBeNull();
      act(() => void fireEvent.click(document.querySelector('[data-outside-block]') as HTMLElement));
      expect(document.querySelector('[data-workflow-item][data-open]'), where).toBeNull();
      expect(document.querySelector('[data-workflow-tab][aria-expanded="true"], [data-workflow-tab][aria-current="true"], [data-workflow-tab][aria-selected="true"]'), where).toBeNull();
      expect([...document.querySelectorAll('[aria-current="true"]')].map((e) => e.getAttribute('data-outside-block')), where).toEqual([outsideId()]);
      unmount();
    }
    // Its tab opens a Workflow again (the one navigation, NF1), with a block of it current.
    render(
      <DesignFrame value={BARE}>
        <TabStrip words={WORDS} orientation="column" />
      </DesignFrame>,
    );
    const first = useStore.getState().workflow.blocks.find((b) => innerWorkflow(b));
    const track = useStack.getState().activeTrack;
    act(() => navigate({ kind: 'workflow', phase: 'lv-erstellung', track, trade: null, station: null, node: first?.id ?? null }));
    expect(document.querySelector('[data-workflow-item][data-open]')).not.toBeNull();
    expect(document.querySelector('[data-outside-block][aria-current="true"]')).toBeNull();
  });
});

describe('the current Baustein and „Ohne Workflow“', () => {
  it('no group „Ohne Workflow“ while every block stands in a Workflow', () => {
    draw();
    expect(document.querySelector('[data-workflow-outside]')).toBeNull();
  });

  it('both sortings mark the open Baustein as current, once', () => {
    for (const view of ['ablauf', 'art'] as const) {
      const { unmount } = draw(false, view);
      const current = [...document.querySelectorAll('[data-lv-station][aria-current="true"]')];
      expect(current.map((c) => c.getAttribute('data-lv-station')), view).toEqual([model?.entry?.id]);
      unmount();
    }
  });
});
