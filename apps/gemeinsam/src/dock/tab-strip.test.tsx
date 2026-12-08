// @vitest-environment jsdom
/**
 * The navigation on top of the frame: the stations of the open workflow stand
 * in the station model's groups (Eingang, übersetzt, Arbeit, Ausgabe, then „ohne Gruppe“), each
 * group's name before its stations, one row; at half width each group folds to one button with its
 * count, the current station named, and a click opens its stations as a small list.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, type NavTarget, type NavWorkflow } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { setNavigator, useNavigation } from './frame.js';
import { useStationModelsOf } from './station-view.js';
import { byCategory, byDataKind, shownGroups, TabStrip, type TabStripWords } from './tab-strip.js';
import { classificationOf, FAMILIES } from '@lv-studio/workflow';
import { BARE } from '../controls/test-design.js';
import { showLvGrid, standAt, useStationModel } from './workflow-tabs.js';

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
  categories: 'Kategorien',
  dataKinds: 'Datenarten',
  noFamily: 'ohne',
  noneInGroup: { sign: '–', name: 'kein Baustein' },
};

let unregister: () => void = () => undefined;
let model: ReturnType<typeof useStationModel> = null;
let all: ReturnType<typeof useStationModelsOf<NavWorkflow>> = [];
/** The targets the navigation was asked for, in order. */
let asked: NavTarget[] = [];

/** Reads the station model the strip reads, for the expectations. */
function Probe() {
  model = useStationModel();
  all = useStationModelsOf((useNavigation()?.workflows ?? []).filter((w) => w.node !== null));
  return null;
}

const draw = (narrow = false) =>
  render(
    <DesignFrame value={BARE}>
      <TabStrip words={WORDS} narrow={narrow} />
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

describe('the stations in their groups', () => {
  it('one row: each group with its name before its stations, in the model’s order; empty groups left out', () => {
    draw();
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const groups = shownGroups(m);
    expect(groups.length).toBeGreaterThan(1);
    const drawn = [...document.querySelectorAll('[data-tab-row="stations"] > [data-station-group]')];
    expect(drawn.map((g) => g.getAttribute('data-station-group'))).toEqual(groups.map((b) => b.group ?? 'ohne'));
    drawn.forEach((g, i) => {
      const bucket = groups[i];
      if (!bucket) throw new Error('Gruppe fehlt');
      // The name first, then the stations of exactly this group.
      expect(g.firstElementChild?.hasAttribute('data-station-group-name')).toBe(true);
      expect(g.firstElementChild?.textContent).toBe(bucket.label);
      expect(g.getAttribute('role')).toBe('tablist');
      expect(g.getAttribute('aria-label')).toBe(bucket.label);
      expect([...g.querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'))).toEqual(bucket.stations.map((s) => s.id));
    });
    // Every station once; no sign drawn per station, the state stays a word.
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(m.stations.length);
    for (const b of document.querySelectorAll('[data-lv-station]')) {
      expect(b.querySelector('svg')).toBeNull();
      expect(b.getAttribute('aria-label')).toMatch(/: \S/);
    }
    // The current station is selected.
    expect(document.querySelector(`[data-lv-station="${model?.entry?.id}"]`)?.getAttribute('aria-selected')).toBe('true');
  });

  it('half width: one button per group with its count, the current station named; a click opens the group’s stations, Escape closes', () => {
    draw(true);
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const groups = shownGroups(m);
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(0);
    const buttons = [...document.querySelectorAll('[data-station-group-button]')];
    expect(buttons.map((b) => b.querySelector('[data-station-group-count]')?.textContent)).toEqual(groups.map((b) => String(b.stations.length)));
    const current = model?.entry;
    if (!current) throw new Error('keine Station');
    const here = document.querySelector('[data-station-group][data-current]') as HTMLElement;
    expect(here.querySelector('[data-station-group-current]')?.textContent).toBe(current.label);
    const other = buttons.find((b) => b.closest('[data-station-group]') !== here) as HTMLElement;
    act(() => void fireEvent.click(other));
    expect(other.getAttribute('aria-expanded')).toBe('true');
    const key = other.getAttribute('data-station-group-button');
    const list = document.querySelector(`[data-station-group-list="${key}"]`) as HTMLElement;
    expect(list.querySelectorAll('[data-lv-station]').length).toBe(groups.find((b) => (b.group ?? 'ohne') === key)?.stations.length);
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(document.querySelector('[data-station-group-list]')).toBeNull();
  });
});

describe('the vertical list (the window „Stationen“ at a side)', () => {
  const drawColumn = (onWorkflow?: (node: string | null) => void) =>
    render(
      <DesignFrame value={BARE}>
        <TabStrip words={WORDS} orientation="column" {...(onWorkflow ? { onWorkflow: (w) => onWorkflow(w.node) } : {})} />
        <Probe />
      </DesignFrame>,
    );

  it('the nodes in their order, the open one unfolded with its blocks under the group words; the others closed', () => {
    drawColumn();
    const m = model?.model;
    if (!m) throw new Error('kein Stationsmodell');
    const items = [...document.querySelectorAll('[data-tab-orientation="column"] > [data-workflow-item]')];
    expect(items.length).toBeGreaterThan(1);
    const open = items.filter((i) => i.hasAttribute('data-open'));
    expect(open).toHaveLength(1);
    const head = open[0]?.querySelector('[data-workflow-tab]');
    expect(head?.getAttribute('aria-current')).toBe('true');
    expect(head?.getAttribute('aria-expanded')).toBe('true');
    // Its blocks, in the groups, each group named first; nothing under the closed ones.
    const groups = shownGroups(m);
    const drawn = [...(open[0]?.querySelectorAll('[data-tab-row="stations"] > [data-station-group]') ?? [])];
    expect(drawn.map((g) => g.getAttribute('data-station-group'))).toEqual(groups.map((b) => b.group ?? 'ohne'));
    for (const g of drawn) {
      expect(g.firstElementChild?.hasAttribute('data-station-group-name')).toBe(true);
      expect(g.getAttribute('aria-orientation')).toBe('vertical');
    }
    expect(document.querySelectorAll('[data-lv-station]').length).toBe(m.stations.length);
    for (const i of items.filter((x) => !x.hasAttribute('data-open'))) {
      expect(i.querySelector('[data-lv-station]')).toBeNull();
      expect(i.querySelector('[data-workflow-tab]')?.getAttribute('aria-expanded')).toBe('false');
    }
    // The full name is said on pointing (the layout cuts a long one).
    for (const b of document.querySelectorAll('[data-workflow-tab]')) expect(b.getAttribute('title')).toBe(b.querySelector('[data-tab-label]')?.textContent);
    for (const b of document.querySelectorAll('[data-lv-station]')) expect(b.getAttribute('title')).toMatch(/: \S/);
  });

  it('a click on a node goes to the layout’s `onWorkflow` when it gives one', () => {
    const chosen: (string | null)[] = [];
    drawColumn((n) => chosen.push(n));
    const closed = document.querySelector('[data-workflow-item]:not([data-open]) [data-workflow-tab]') as HTMLElement;
    act(() => void fireEvent.click(closed));
    expect(chosen).toEqual([closed.getAttribute('data-workflow-tab')]);
  });

  it('the group words come from the layout’s Design, the model’s German labels without them', () => {
    const words = { eingang: 'input', uebersetzt: 'data', arbeit: 'work', ausgabe: 'output', ohne: 'ohne Gruppe' };
    render(
      <DesignFrame value={{ ...BARE, texts: { ...BARE.texts, stationGroups: words } }}>
        <TabStrip words={WORDS} orientation="column" />
        <Probe />
      </DesignFrame>,
    );
    const names = [...document.querySelectorAll('[data-station-group-name]')].map((n) => n.textContent);
    expect(names.length).toBeGreaterThan(1);
    for (const n of names) expect(Object.values(words)).toContain(n);
  });
});

describe('the view „Kategorie“ (frame: every Baustein of the Workflow by input, data, work, output)', () => {
  const drawView = (orientation: 'row' | 'column') =>
    render(
      <DesignFrame value={BARE}>
        <TabStrip words={WORDS} orientation={orientation} view="kategorie" />
        <Probe />
      </DesignFrame>,
    );

  it('byCategory: the four groups always, in their order; each block in the group its station model gives it, workflow order then station order', () => {
    drawView('column');
    expect(all.length).toBeGreaterThan(1);
    const buckets = byCategory(all);
    expect(buckets.slice(0, 4).map((b) => b.group)).toEqual(['eingang', 'uebersetzt', 'arbeit', 'ausgabe']);
    // The same grouping as the view „Stationen“: the model's buckets, flattened in workflow order.
    for (const b of buckets) {
      const expected = all.flatMap(({ workflow, model: m }) => (m?.groups.find((g) => g.group === b.group)?.stations ?? []).map((s) => `${workflow.node}/${s.id}`));
      expect(b.entries.map((c) => `${c.workflow.node}/${c.entry.id}`)).toEqual(expected);
    }
    // Every block of every workflow exactly once.
    const count = all.reduce((n, x) => n + (x.model?.stations.length ?? 0), 0);
    expect(buckets.reduce((n, b) => n + b.entries.length, 0)).toBe(count);
  });

  it('byDataKind: each block under the family the catalogue gives it, families in the catalogue’s order, only those holding a block', () => {
    drawView('column');
    const buckets = byDataKind(all, 'ohne');
    const order = FAMILIES.map((f) => f.code as string);
    const codes = buckets.filter((b) => b.family !== null).map((b) => b.family as string);
    expect(codes).toEqual([...codes].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    for (const b of buckets) {
      expect(b.entries.length).toBeGreaterThan(0);
      for (const c of b.entries) expect(classificationOf(c.entry.type)?.family ?? null).toBe(b.family);
    }
    const count = all.reduce((n, x) => n + (x.model?.stations.length ?? 0), 0);
    expect(buckets.reduce((n, b) => n + b.entries.length, 0)).toBe(count);
    expect(byDataKind([], 'ohne')).toEqual([]);
  });

  it('byCategory: an empty group stays; the blocks without a group only when there are some', () => {
    expect(byCategory([]).map((b) => [b.group, b.entries.length])).toEqual([
      ['eingang', 0],
      ['uebersetzt', 0],
      ['arbeit', 0],
      ['ausgabe', 0],
    ]);
  });

  it('the column: each group word with its blocks, the Station’s name behind each; an empty group keeps its word with the dash; the open block is current', () => {
    drawView('column');
    const buckets = byCategory(all);
    const drawn = [...document.querySelectorAll('[data-tab-view="kategorie"] > [data-category-group]')];
    expect(drawn.map((g) => g.getAttribute('data-category-group'))).toEqual(buckets.map((b) => b.group ?? 'ohne'));
    drawn.forEach((g, i) => {
      const b = buckets[i];
      if (!b) throw new Error('Gruppe fehlt');
      expect(g.firstElementChild?.textContent).toBe(b.label);
      const tabs = [...g.querySelectorAll('[data-lv-station]')];
      expect(tabs.map((t) => t.getAttribute('data-lv-station'))).toEqual(b.entries.map((c) => c.entry.id));
      tabs.forEach((t, k) => {
        expect(t.querySelector('[data-tab-where]')?.textContent).toBe(b.entries[k]?.workflow.label);
      });
      if (b.entries.length === 0) expect(g.querySelector('[data-category-empty]')?.textContent).toBe('–');
      else expect(g.querySelector('[data-category-empty]')).toBeNull();
    });
    const current = [...document.querySelectorAll('[data-lv-station][aria-current="true"]')];
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute('data-lv-station')).toBe(model?.entry?.id);
  });

  it('a click on a block takes the one path: the navigation to the same target as in the view „Stationen“', () => {
    drawView('column');
    const buckets = byCategory(all);
    const pick = buckets.flatMap((b) => b.entries).find((c) => !c.workflow.active);
    if (!pick) throw new Error('kein Baustein einer anderen Station');
    const button = [...document.querySelectorAll(`[data-lv-station="${pick.entry.id}"]`)].find((b) => b.querySelector('[data-tab-where]')?.textContent === pick.workflow.label) as HTMLElement;
    act(() => void fireEvent.click(button));
    expect(asked.at(-1)).toEqual(pick.entry.nav.target);
  });

  it('two rows: the group words first, the one holding the open block chosen; a word shows its blocks', () => {
    drawView('row');
    const buckets = byCategory(all);
    const words = [...document.querySelectorAll('[data-tab-row="categories"] > [data-category-tab]')];
    expect(words.map((w) => w.textContent)).toEqual(buckets.map((b) => b.label));
    const holding = buckets.find((b) => b.entries.some((c) => c.workflow.active && c.entry.id === model?.entry?.id));
    expect(document.querySelector('[data-category-tab][aria-selected="true"]')?.getAttribute('data-category-tab')).toBe(holding?.group ?? 'ohne');
    const other = buckets.find((b) => b !== holding) ?? buckets[0];
    if (!other) throw new Error('keine Gruppe');
    act(() => void fireEvent.click(document.querySelector(`[data-category-tab="${other.group ?? 'ohne'}"]`) as HTMLElement));
    const row = document.querySelector('[data-tab-row="stations"]') as HTMLElement;
    expect(row.getAttribute('data-category-group')).toBe(other.group ?? 'ohne');
    expect([...row.querySelectorAll('[data-lv-station]')].map((t) => t.getAttribute('data-lv-station'))).toEqual(other.entries.map((c) => c.entry.id));
  });

  it('the view „Stationen“ marks the open block as current too', () => {
    draw();
    const current = [...document.querySelectorAll('[data-lv-station][aria-current="true"]')];
    expect(current.map((c) => c.getAttribute('data-lv-station'))).toEqual([model?.entry?.id]);
  });
});
