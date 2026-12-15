// @vitest-environment jsdom
import { confirmBlockCheckpoint, type NavTarget, setBlockCheckpoint, setBlockFrozen, useStack, useStore } from '@lv-studio/app-state';
import { addTrack, createStack, trackById, workflowNodesOf } from '@lv-studio/stapel';
import {
  changeWorkflowAtPath,
  definitionOf,
  INPUT_NODE_ID,
  instanceLabel,
  levelLine,
  levelView,
  portFamily,
  reportId,
  ROLE_NAME,
  ROLE_ORDER,
  roleOf,
  type Workflow,
} from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { setNavigator } from './frame.js';
import { surfaceTarget } from './level.js';
import { fitScale, NET_LEAST, netBounds, NetMapLevel, NetMapView, shownScale } from './net-map.js';
import { select, selectionNow } from './selection.js';

const t = TEXTS.transitMap.net;
const LV = 'bodenbelag/lv-erstellung';
let jumps: NavTarget[] = [];
let unregister: () => void = () => undefined;

const live = () => useStore.getState().workflow;
const nodes = () => workflowNodesOf({ workflow: live() });
/** The first Workflow node with an IN (a node of the template may start without one). */
const firstNode = () => (nodes().find((n) => levelView(live(), [n.id]).blocks.some((b) => b.definition === INPUT_NODE_ID)) ?? nodes()[0])?.id as string;
const labelOf = (path: readonly string[]) => (id: string) => {
  const b = levelView(live(), path).blocks.find((x) => x.id === id);
  return b ? instanceLabel(b) : id;
};

beforeEach(() => {
  jumps = [];
  unregister = setNavigator((target) => {
    jumps.push(target);
  });
  const now = '2026-11-28T08:00:00.000Z';
  const r = addTrack(createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now }), { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  useStack.setState({ stack: r.stack, activeTrack: LV, activeNode: null });
  useStore.setState({ workflow: trackById(r.stack, LV).workflow, kitPath: [], runReport: null, runFingerprints: null });
  select(null);
});
afterEach(() => {
  unregister();
  cleanup();
});

const draw = (legend = false, whole = false, onWholeEnd?: () => void) =>
  render(
    <DesignFrame value={BARE}>
      <NetMapView legend={legend} whole={whole} onWholeEnd={onWholeEnd} />
    </DesignFrame>,
  );
const stopIds = () => [...document.querySelectorAll('[data-stop]')].map((s) => s.getAttribute('data-stop'));

describe('the Fahrplan shows the level the Baukasten shows (NE3)', () => {
  it('in a Workflow: exactly its Bausteine, IN and OUT included, in the order of the run, joined by its wires', () => {
    useStore.setState({ kitPath: [firstNode()] });
    draw();
    const view = levelView(live(), [firstNode()]);
    expect(stopIds()).toEqual(view.blocks.map((b) => b.id));
    expect(view.blocks.some((b) => b.definition === INPUT_NODE_ID)).toBe(true);
    expect(document.querySelectorAll('[data-segment]').length).toBe(view.wires.length);
    for (const b of view.blocks) {
      const g = document.querySelector(`[data-stop="${b.id}"]`);
      // The sign of its Art (the Baukasten's), its name above, its state in a word below.
      expect(g?.getAttribute('data-stop-art')).toBe(roleOf(definitionOf(b) ?? b.definition) ?? 'uebersetzer');
      expect(g?.querySelector('[data-stop-name]')?.textContent).toBe(instanceLabel(b));
      expect(g?.querySelector('[data-stop-state]')?.textContent).toBe(TEXTS.node.tier[g?.getAttribute('data-state') ?? '']);
    }
    // Each line wears its Datenart's family (the Baukasten's cable colour, NF3); nothing else does.
    const segments = [...document.querySelectorAll('[data-segment]')];
    expect(segments.map((g) => g.getAttribute('data-fam'))).toEqual(levelLine(view).segments.map((g) => portFamily(g.kind)));
    expect(document.querySelectorAll('[data-net-map] [data-fam]').length).toBe(segments.length);
    // Reduced: no plaques, no Datenart's name, no files, no ids written; no class and no colour in the shared part.
    expect(document.querySelector('[data-net-map] [data-kit-plaque], [data-net-map] [data-plaque], [data-net-map] [data-file], [data-stop-kind]')).toBeNull();    expect(document.querySelector('[data-net-map] [class]')).toBeNull();
    expect(document.querySelector('[data-net-map] [style]')).toBeNull();
    expect(document.querySelector('[data-net-map]')?.textContent).not.toContain(firstNode());
  });

  it('one level up: the Workflows of the Vergabeeinheit as capsules with their names, joined by their wires', () => {
    draw();
    const view = levelView(live(), []);
    expect(stopIds()).toEqual(view.blocks.map((b) => b.id));
    expect(stopIds()).toEqual(expect.arrayContaining(nodes().map((n) => n.id)));
    expect(document.querySelector('[data-net-upper]')).not.toBeNull();
    for (const n of nodes()) expect(document.querySelector(`[data-stop="${n.id}"]`)?.hasAttribute('data-stop-workflow')).toBe(true);
    expect(document.querySelectorAll('[data-segment]').length).toBe(view.wires.length);
    // Here too each line wears its Datenart's family, and a line that bends bends round (NF3).
    const line = levelLine(view);
    const drawn = [...document.querySelectorAll('[data-segment]')];
    expect(drawn.map((g) => g.getAttribute('data-fam'))).toEqual(line.segments.map((g) => portFamily(g.kind)));
    line.segments.forEach((g, i) => {
      const d = drawn[i]?.getAttribute('d') ?? '';
      expect(d.includes('A')).toBe(g.points.length > 2);
    });
  });

  it('a Prüfpunkt: its sign ◆ at the output, open or confirmed (✓), named in the tooltip and the stop’s name; no „prüfen“ from it (NF3)', () => {
    const working = (id: string) => levelView(live(), [id]).blocks.find((b) => b.definition !== INPUT_NODE_ID && b.definition !== 'ausgang');
    const node = nodes().find((n) => working(n.id))?.id as string;
    const target = node ? working(node) : undefined;
    if (!target) throw new Error('no Baustein');
    const rid = reportId([node], target.id);
    // It ran and gave something, so an open Prüfpunkt would once have said „prüfen“.
    useStore.setState({ kitPath: [node], runReport: { ran: [rid], skipped: [], outputs: new Map([[rid, { list: [{}] }]]), cyclic: false } });
    setBlockCheckpoint(rid, true);
    draw();
    const stop = () => document.querySelector(`[data-stop="${target.id}"]`) as Element;
    const mark = () => stop().querySelector('[data-stop-checkpoint]');
    expect(mark()?.getAttribute('data-stop-checkpoint')).toBe('open');
    expect(mark()?.querySelector('[data-checkpoint-sign]')).not.toBeNull();
    expect(mark()?.querySelector('[data-checkpoint-done]')).toBeNull();
    expect(mark()?.querySelector('title')?.textContent).toBe(TEXTS.refresh.checkpointOpen);
    expect(stop().getAttribute('aria-label')).toContain(TEXTS.refresh.checkpointOpen);
    expect(stop().getAttribute('data-state')).not.toBe('warnung');
    expect(stop().querySelector('[data-stop-state]')?.textContent).not.toBe(TEXTS.node.tier.warnung);
    // Confirmed: the ◆ with ✓ beside it, named so.
    act(() => confirmBlockCheckpoint(rid));
    expect(mark()?.getAttribute('data-stop-checkpoint')).toBe('confirmed');
    expect(mark()?.querySelector('[data-checkpoint-sign]')).not.toBeNull();
    expect(mark()?.querySelector('[data-checkpoint-done]')).not.toBeNull();
    expect(mark()?.querySelector('title')?.textContent).toBe(TEXTS.refresh.checkpointConfirmed);
    expect(stop().getAttribute('aria-label')).toContain(TEXTS.refresh.checkpointConfirmed);
    // Without a Prüfpunkt: no sign.
    act(() => setBlockCheckpoint(rid, false));
    expect(mark()).toBeNull();
    expect(stop().getAttribute('aria-label')).not.toContain(TEXTS.refresh.checkpointConfirmed);
  });

  it('a held result („Ergebnis festhalten“): the pin at the stop and „festgehalten“ in its name, not the paler stop alone', () => {
    const working = (id: string) => levelView(live(), [id]).blocks.find((b) => b.definition !== INPUT_NODE_ID && b.definition !== 'ausgang');
    const node = nodes().find((n) => working(n.id))?.id as string;
    const target = node ? working(node) : undefined;
    if (!target) throw new Error('no Baustein');
    const rid = reportId([node], target.id);
    useStore.setState({ kitPath: [node], runReport: { ran: [rid], skipped: [], outputs: new Map([[rid, { list: [{}] }]]), cyclic: false } });
    expect(setBlockFrozen(rid, true).refused).toBeUndefined();
    draw();
    const stop = () => document.querySelector(`[data-stop="${target.id}"]`) as Element;
    expect(stop().hasAttribute('data-frozen')).toBe(true);
    expect(stop().querySelector('[data-stop-frozen] title')?.textContent).toBe(TEXTS.refresh.frozenWord);
    expect(stop().querySelector('[data-stop-frozen] [data-pin-ground]')).not.toBeNull();
    expect(stop().getAttribute('aria-label')).toContain(TEXTS.refresh.frozenWord);
    act(() => void setBlockFrozen(rid, false));
    expect(stop().querySelector('[data-stop-frozen]')).toBeNull();
    expect(stop().getAttribute('aria-label')).not.toContain(TEXTS.refresh.frozenWord);
  });

  it('follows the Baukasten at once: a Baustein put in or taken out, a level entered', () => {
    useStore.setState({ kitPath: [firstNode()] });
    draw();
    const before = stopIds();
    act(() => {
      useStore.setState({
        workflow: changeWorkflowAtPath(live(), [firstNode()], (w): Workflow => ({ ...w, blocks: [...w.blocks, { id: 'normverweise-9', definition: 'normverweise', config: {} }] })),
      });
    });
    expect(stopIds()).toEqual(levelView(live(), [firstNode()]).blocks.map((b) => b.id));
    expect(stopIds()).toContain('normverweise-9');
    act(() => {
      useStore.setState({ workflow: changeWorkflowAtPath(live(), [firstNode()], (w): Workflow => ({ ...w, blocks: w.blocks.filter((b) => b.id !== 'normverweise-9') })) });
    });
    expect(stopIds()).toEqual(before);
    act(() => useStore.getState().kitJump([]));
    expect(stopIds()).toEqual(levelView(live(), []).blocks.map((b) => b.id));
  });

  it('a stop is a button: a Baustein opens its page (`surfaceTarget`); IN and OUT list their files under the stop, never the Baukasten; one level up a Workflow is only chosen (NF1)', () => {
    // A Workflow with a Baustein that has a page (the LV).
    const paged = nodes().find((n) => levelView(live(), [n.id]).blocks.some((b) => b.definition === 'lv'))?.id as string;
    useStore.setState({ kitPath: [paged] });
    draw();
    const withPage = levelView(live(), [paged]).blocks.find((b) => surfaceTarget(b.id) !== null);
    if (!withPage) throw new Error('no block with a page');
    const g = document.querySelector(`[data-stop="${withPage.id}"]`) as Element;
    expect(g.getAttribute('role')).toBe('button');
    expect(g.getAttribute('tabindex')).toBe('0');
    expect(g.getAttribute('aria-label')).toContain(instanceLabel(withPage));
    act(() => void fireEvent.keyDown(g, { key: 'Enter' }));
    expect(jumps.at(-1)).toEqual(surfaceTarget(withPage.id));
    cleanup();
    const node = firstNode();
    act(() => useStore.getState().kitJump([node]));
    draw();
    const input = levelView(live(), [node]).blocks.find((b) => b.definition === INPUT_NODE_ID);
    if (!input) throw new Error('no IN');
    const before = jumps.length;
    act(() => void fireEvent.click(document.querySelector(`[data-stop="${input.id}"]`) as Element));
    // No jump at all, the Baukasten least of all: IN is chosen and its files stand under it.
    expect(jumps.length).toBe(before);
    expect(selectionNow()).toMatchObject({ kind: 'block', track: LV, node, id: input.id });
    const list = document.querySelector(`[data-boundary-files="${input.id}"]`) as HTMLElement;
    expect(list.getAttribute('data-boundary-place')).toBe('fahrplan');
    const names = [...list.querySelectorAll('[data-boundary-file]')].map((b) => b.textContent);
    const none = list.querySelector('[data-boundary-files-none]');
    // Either the files by name or „keine Dateien“: never both, never nothing.
    expect(names.length > 0 !== (none !== null)).toBe(true);
    // „in der Ablage zeigen“: the page of the Ablage, and the list closes.
    act(() => void fireEvent.click(list.querySelector('[data-boundary-files-ablage]') as Element));
    expect(jumps.at(-1)).toEqual({ kind: 'werkzeug', id: 'ablage' });
    expect(document.querySelector('[data-boundary-files]')).toBeNull();
    // A second press on IN closes what the first opened; Escape too.
    act(() => void fireEvent.click(document.querySelector(`[data-stop="${input.id}"]`) as Element));
    expect(document.querySelector('[data-boundary-files]')).not.toBeNull();
    act(() => void fireEvent.click(document.querySelector(`[data-stop="${input.id}"]`) as Element));
    expect(document.querySelector('[data-boundary-files]')).toBeNull();
    act(() => void fireEvent.click(document.querySelector(`[data-stop="${input.id}"]`) as Element));
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(document.querySelector('[data-boundary-files]')).toBeNull();
    cleanup();
    act(() => useStore.getState().kitJump([]));
    draw();
    const second = nodes()[1]?.id as string;
    const upper = jumps.length;
    act(() => void fireEvent.click(document.querySelector(`[data-stop="${second}"]`) as Element));
    expect(jumps.length).toBe(upper);
    expect(selectionNow()).toEqual({ kind: 'workflow', track: LV, node: second });
  });

  it('the legend: the five Arten with their signs (the Baukasten’s), a Workflow, the state word', () => {
    draw(true);
    const legend = screen.getByRole('group', { name: TEXTS.transitMap.legend });
    expect([...legend.querySelectorAll('[data-key="stop"]')].map((l) => l.textContent)).toEqual([...ROLE_ORDER.map((r) => ROLE_NAME[r]), t.legend.workflow]);
    expect([...legend.querySelectorAll('[data-art-key]')].map((k) => k.getAttribute('data-art-key'))).toEqual(['uebersetzer', 'hauptbaustein', 'ausgabe', 'ansicht', 'struktur']);
    // The pin of a held result, with its word.
    const held = legend.querySelector('[data-key="held"]');
    expect(held?.textContent).toBe(TEXTS.refresh.frozenWord);
    expect(held?.querySelector('svg[data-pin-sign]')).not.toBeNull();
    for (const r of ROLE_ORDER) expect(t.kinds[r]).toBe(ROLE_NAME[r]);
    cleanup();
    draw(false);
    expect(document.querySelector('[data-transit-legend]')).toBeNull();
  });
});

describe('the Fahrplan fits its window', () => {
  const svg = () => document.querySelector('[data-net]') as SVGSVGElement;
  const bounds = () => netBounds(levelLine(levelView(live(), [])), labelOf([]));

  it('the scale that shows a drawing whole: the smaller ratio, never above 1, never below the zoom’s least', () => {
    expect(fitScale({ width: 1000, height: 400 }, { width: 500, height: 400 })).toBe(0.5);
    expect(fitScale({ width: 1000, height: 400 }, { width: 2000, height: 100 })).toBe(0.25);
    expect(fitScale({ width: 1000, height: 400 }, { width: 2000, height: 1000 })).toBe(1);
    expect(fitScale({ width: 1000, height: 400 }, { width: 100, height: 40 })).toBe(0.25);
    expect(fitScale({ width: 1000, height: 400 }, null)).toBe(1);
    expect(fitScale({ width: 1000, height: 400 }, { width: 0, height: 0 })).toBe(1);
  });

  it('the scale it is shown at: the fitted one, never below 60 %; „Einpassen“ (whole) the fitted one even below', () => {
    expect(NET_LEAST).toBe(0.6);
    expect(shownScale({ width: 1000, height: 400 }, { width: 800, height: 400 }, false)).toBe(0.8);
    expect(shownScale({ width: 1000, height: 400 }, { width: 500, height: 400 }, false)).toBe(0.6);
    expect(shownScale({ width: 1000, height: 400 }, { width: 500, height: 400 }, true)).toBe(0.5);
    expect(shownScale({ width: 1000, height: 400 }, { width: 2000, height: 1000 }, false)).toBe(1);
    expect(shownScale({ width: 1000, height: 400 }, { width: 2000, height: 1000 }, true)).toBe(1);
    expect(shownScale({ width: 1000, height: 400 }, null, false)).toBe(1);
  });

  it('its view box holds all that is painted, every name inside it', () => {
    draw();
    const b = bounds();
    expect(svg().getAttribute('viewBox')).toBe(`${b.left} ${b.top} ${b.width} ${b.height}`);
    for (const text of document.querySelectorAll('[data-stop-name]')) {
      const x = Number(text.getAttribute('x'));
      expect(x).toBeGreaterThanOrEqual(b.left);
      expect(x).toBeLessThanOrEqual(b.left + b.width);
    }
  });

  /** A measured room for the map's scroller, and the resize observer's call. */
  const measuredRoom = (start: { width: number; height: number }) => {
    const box = { room: start, observed: null as (() => void) | null };
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-net-scroll') ? box.room.width : 0;
    });
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-net-scroll') ? box.room.height : 0;
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          box.observed = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const restore = () => {
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    };
    return { box, restore };
  };

  it('on opening and on every change of its size it fits the room, never below 60 %; Ctrl + wheel zooms until the next change', () => {
    const b = bounds();
    const { box, restore } = measuredRoom({ width: Math.ceil(b.width * 0.8), height: Math.ceil(b.height * 0.8) });
    try {
      draw();
      const shown = (r: { width: number; height: number }) => Math.floor(b.width * shownScale(b, r, false));
      expect(Number(svg().getAttribute('width'))).toBe(shown(box.room));
      expect(Number(svg().getAttribute('width'))).toBeLessThanOrEqual(box.room.width);
      // Ctrl + wheel up: larger; the wheel alone scrolls and zooms nothing.
      const scroller = document.querySelector('[data-net-scroll]') as HTMLElement;
      act(() => void scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true })));
      expect(Number(svg().getAttribute('width'))).toBe(shown(box.room));
      const zoom = new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => void scroller.dispatchEvent(zoom));
      expect(zoom.defaultPrevented).toBe(true);
      expect(Number(svg().getAttribute('width'))).toBeGreaterThan(shown(box.room));
      // The window gets much smaller: the map stays at 60 % and the window scrolls.
      box.room = { width: Math.floor(b.width * 0.3), height: Math.floor(b.height * 0.3) };
      act(() => box.observed?.());
      expect(Number(svg().getAttribute('width'))).toBe(Math.floor(b.width * NET_LEAST));
      expect(Number(svg().getAttribute('width'))).toBeGreaterThan(box.room.width);
    } finally {
      restore();
    }
  });

  it('„Einpassen“ (whole) fits the whole map even below 60 %; a Ctrl + wheel zoom leaves it and holds', () => {
    const b = bounds();
    const { box, restore } = measuredRoom({ width: Math.floor(b.width * 0.3), height: Math.floor(b.height * 0.3) });
    let ended = 0;
    try {
      const view = draw(false, true, () => ended++);
      const whole = Math.floor(b.width * fitScale(b, box.room));
      expect(Number(svg().getAttribute('width'))).toBe(whole);
      expect(whole).toBeLessThan(Math.floor(b.width * NET_LEAST));
      const scroller = document.querySelector('[data-net-scroll]') as HTMLElement;
      act(() => void scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })));
      expect(ended).toBe(1);
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole={false} onWholeEnd={() => ended++} />
        </DesignFrame>,
      );
      const zoomed = Number(svg().getAttribute('width'));
      expect(zoomed).toBeGreaterThan(whole);
      expect(zoomed).toBeLessThan(Math.floor(b.width * NET_LEAST));
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole onWholeEnd={() => ended++} />
        </DesignFrame>,
      );
      expect(Number(svg().getAttribute('width'))).toBe(whole);
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole={false} onWholeEnd={() => ended++} />
        </DesignFrame>,
      );
      expect(Number(svg().getAttribute('width'))).toBe(Math.floor(b.width * NET_LEAST));
      expect(ended).toBe(1);
    } finally {
      restore();
    }
  });
});

describe('the row „Ebene“ under the head moves the Fahrplan and the Baukasten together', () => {
  const row = () => {
    render(
      <DesignFrame value={BARE}>
        <NetMapLevel />
      </DesignFrame>,
    );
    return document.querySelector('[data-net-level]') as HTMLElement;
  };

  it('in a Workflow: „Ebene: Projekt › VE › Workflow“, the Workflow current; the VE goes one level up in both', () => {
    const node = nodes()[0];
    if (!node) throw new Error('no node');
    useStore.setState({ kitPath: [node.id] });
    const r = row();
    const steps = [...r.querySelectorAll('[data-net-level-step]')];
    expect(steps.map((x) => x.getAttribute('data-net-level-step'))).toEqual(['project', 've', 'workflow']);
    expect(steps.map((x) => x.textContent?.replace('›', ''))).toEqual(['Bürohaus Lindenhof', 'Bodenbelag', node.label]);
    expect(steps[2]?.getAttribute('aria-current')).toBe('location');
    expect(r.querySelector('[data-net-level-word]')?.textContent).toBe(`${TEXTS.transitMap.level}:`);
    act(() => void fireEvent.click(r.querySelector('[data-net-level-up]') as HTMLElement));
    expect(useStore.getState().kitPath).toEqual([]);
  });

  it('one level up: „Ebene: Projekt › VE“, the VE current, nothing to go up to', () => {
    const r = row();
    const steps = [...r.querySelectorAll('[data-net-level-step]')];
    expect(steps.map((x) => x.getAttribute('data-net-level-step'))).toEqual(['project', 've']);
    expect(steps[1]?.getAttribute('aria-current')).toBe('location');
    expect(r.querySelector('[data-net-level-up]')).toBeNull();
  });
});
