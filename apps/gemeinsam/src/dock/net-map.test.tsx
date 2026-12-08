// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { addTrack, createStack, isFamilyLine, netLabelBox, netLayout, netLinesOf, trackById } from '@lv-studio/stapel';
import { FAMILIES, familyInfo } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { fitScale, NET_LEAST, netBounds, NetMapLevel, NetMapView, shownScale } from './net-map.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.transitMap.net;
const LV = 'bodenbelag/lv-erstellung';
let opened: string[] = [];
let jumps: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  opened = [];
  jumps = [];
  unregister = setNavigator((target) => {
    jumps.push(target);
  });
  const now = '2026-11-28T08:00:00.000Z';
  const r = addTrack(createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now }), { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  useStack.setState({ stack: r.stack, activeTrack: LV });
  useStore.setState({ workflow: trackById(r.stack, LV).workflow, kitPath: [] });
});
afterEach(() => {
  unregister();
  cleanup();
});

const draw = (legend = false, whole = false, onWholeEnd?: () => void) =>
  render(
    <DesignFrame value={BARE}>
      <NetMapView legend={legend} whole={whole} onWholeEnd={onWholeEnd} onStation={(track, block) => opened.push(`${track}#${block}`)} />
    </DesignFrame>,
  );

describe('the Fahrplan after „Netz fein“: it draws what `netLayout` places, nothing of its own', () => {
  it('one stop per stop of the model, by report id, with its kind and line; one piece of track per wire', () => {
    draw();
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    const model = netLayout(trackById(stack, LV));
    const stops = [...document.querySelectorAll('[data-stop]')];
    expect(stops.map((s) => s.getAttribute('data-stop'))).toEqual(model.stops.map((s) => s.rid));
    for (const s of model.stops) {
      const g = document.querySelector(`[data-stop="${s.rid}"]`);
      expect(g?.getAttribute('data-stop-kind')).toBe(s.kind);
      expect(g?.getAttribute('data-line')).toBe(s.line);
      expect(g?.getAttribute('data-fam')).toBe(s.line);
    }
    expect(document.querySelectorAll('[data-segment]').length).toBe(model.segments.length);
    // Every piece of track and every plaque is one of the ten families, named by `data-fam` like a
    // wire in the Baukasten; the plaque shows the family's letters.
    const families = FAMILIES.map((f) => f.code as string);
    for (const p of document.querySelectorAll('[data-segment], [data-plaque]')) {
      expect(families).toContain(p.getAttribute('data-line'));
      expect(p.getAttribute('data-fam')).toBe(p.getAttribute('data-line'));
    }
    for (const p of document.querySelectorAll('[data-plaque]')) expect(p.textContent).toBe(p.getAttribute('data-line'));
    // No class and no colour in the shared part.
    expect(document.querySelector('[data-net-map] [class]')).toBeNull();
    expect(document.querySelector('[data-net-map] [style]')).toBeNull();
  });

  it('a stop is a button: a click and Enter lead to the block at its node', () => {
    draw();
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    const model = netLayout(trackById(stack, LV));
    const first = model.stops[0];
    const last = model.stops.at(-1);
    if (!first || !last) throw new Error('no stops');
    const a = document.querySelector(`[data-stop="${first.rid}"]`) as Element;
    expect(a.getAttribute('role')).toBe('button');
    expect(a.getAttribute('tabindex')).toBe('0');
    expect(a.getAttribute('aria-label')).toContain(first.label);
    act(() => void fireEvent.click(a));
    act(() => void fireEvent.keyDown(document.querySelector(`[data-stop="${last.rid}"]`) as Element, { key: 'Enter' }));
    expect(jumps).toEqual([
      { kind: 'workflow', phase: 'lv-erstellung', track: LV, trade: 'bodenbelag', node: first.node, station: first.block },
      { kind: 'workflow', phase: 'lv-erstellung', track: LV, trade: 'bodenbelag', node: last.node, station: last.block },
    ]);
    expect(opened).toEqual([]);
  });

  it('what is not current carries „!“ in its name and its words in its label, and the way out of it is dotted', () => {
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    const model = netLayout(trackById(stack, LV));
    const from = model.segments[0]?.from;
    if (!from) throw new Error('no track');
    // The open Spur's marks: a remembered run whose fingerprint no longer matches makes it not current.
    const track = trackById(stack, LV);
    const lastRun = { at: '2026-11-28T08:00:00.000Z', nodes: { [from]: { state: 'veraltet' as const } }, fingerprints: {} };
    useStack.setState({ stack: { ...stack, tracks: stack.tracks.map((x) => (x.id === track.id ? { ...x, lastRun } : x)) }, activeTrack: null });
    draw();
    const g = document.querySelector(`[data-stop="${from}"]`);
    expect(g?.getAttribute('data-state')).toBe('veraltet');
    expect(g?.querySelector('[data-stop-name]')?.textContent).toContain(t.signs.stale);
    expect(g?.getAttribute('aria-label')).toContain(t.signWords.stale);
    expect(document.querySelectorAll('[data-segment][data-stale]').length).toBeGreaterThan(0);
  });

  it('the legend: Linien (only the families this Workflow uses, by letters and name), Stationen, Zeichen', () => {
    draw(true);
    const legend = screen.getByRole('group', { name: TEXTS.transitMap.legend });
    expect([...legend.querySelectorAll('[data-legend-part] > b')].map((b) => b.textContent)).toEqual([t.legend.lines, t.legend.stops, t.legend.signs]);
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    const used = netLinesOf(netLayout(trackById(stack, LV)));
    expect(used.length).toBeGreaterThan(0);
    expect(used.length).toBeLessThan(FAMILIES.length);
    expect([...legend.querySelectorAll('[data-key="line"]')].map((l) => l.textContent)).toEqual(used.map((f) => (isFamilyLine(f) ? `${f}${familyInfo(f).name}` : t.legend.neutral)));
    expect(legend.querySelectorAll('[data-key="stop"]').length).toBe(5);
    cleanup();
    draw(false);
    expect(document.querySelector('[data-transit-legend]')).toBeNull();
  });
});

describe('the Fahrplan fits its window', () => {
  const svg = () => document.querySelector('[data-net]') as SVGSVGElement;
  const model = () => {
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    return netLayout(trackById(stack, LV));
  };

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

  it('the drawing holds every name where the model puts it, and its view box all that is painted', () => {
    draw();
    const m = model();
    const b = netBounds(m);
    expect(svg().getAttribute('viewBox')).toBe(`${b.left} ${b.top} ${b.width} ${b.height}`);
    for (const s of m.stops) {
      const text = document.querySelector(`[data-stop="${s.rid}"] [data-stop-name]`) as SVGTextElement;
      const box = netLabelBox(s);
      expect(text.getAttribute('text-anchor')).toBe(box.anchor);
      // Every name lies inside the view box.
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
    const b = netBounds(model());
    const { box, restore } = measuredRoom({ width: Math.ceil(b.width * 0.8), height: Math.ceil(b.height * 0.8) });
    try {
      draw();
      const shown = (r: { width: number; height: number }) => Math.floor(b.width * shownScale(b, r, false));
      expect(Number(svg().getAttribute('width'))).toBe(shown(box.room));
      expect(Number(svg().getAttribute('width'))).toBeLessThanOrEqual(box.room.width);
      expect(Number(svg().getAttribute('height'))).toBeLessThanOrEqual(box.room.height);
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
    const b = netBounds(model());
    const { box, restore } = measuredRoom({ width: Math.floor(b.width * 0.3), height: Math.floor(b.height * 0.3) });
    let ended = 0;
    try {
      const view = draw(false, true, () => ended++);
      const whole = Math.floor(b.width * fitScale(b, box.room));
      expect(Number(svg().getAttribute('width'))).toBe(whole);
      expect(Number(svg().getAttribute('width'))).toBeLessThanOrEqual(box.room.width);
      expect(whole).toBeLessThan(Math.floor(b.width * NET_LEAST));
      // A zoom leaves „Einpassen“: the layout is told, the zoomed scale holds after it clears its switch.
      const scroller = document.querySelector('[data-net-scroll]') as HTMLElement;
      act(() => void scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })));
      expect(ended).toBe(1);
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole={false} onWholeEnd={() => ended++} onStation={() => undefined} />
        </DesignFrame>,
      );
      const zoomed = Number(svg().getAttribute('width'));
      expect(zoomed).toBeGreaterThan(whole);
      expect(zoomed).toBeLessThan(Math.floor(b.width * NET_LEAST));
      // Pressed again: the zoom goes, the whole map fits.
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole onWholeEnd={() => ended++} onStation={() => undefined} />
        </DesignFrame>,
      );
      expect(Number(svg().getAttribute('width'))).toBe(whole);
      // Pressed once more: back to 60 % at least.
      view.rerender(
        <DesignFrame value={BARE}>
          <NetMapView whole={false} onWholeEnd={() => ended++} onStation={() => undefined} />
        </DesignFrame>,
      );
      expect(Number(svg().getAttribute('width'))).toBe(Math.floor(b.width * NET_LEAST));
      expect(ended).toBe(1);
    } finally {
      restore();
    }
  });

  it('the row under the head says where it stands: „Ebene: Projekt › VE › Workflow“ with their names, the Workflow drawn marked as the current place', () => {
    render(
      <DesignFrame value={BARE}>
        <NetMapLevel />
      </DesignFrame>,
    );
    const row = document.querySelector('[data-net-level]') as HTMLElement;
    const steps = [...row.querySelectorAll('[data-net-level-step]')];
    expect(steps.map((x) => x.getAttribute('data-net-level-step'))).toEqual(['project', 've', 'workflow']);
    expect(steps.map((x) => x.textContent)).toEqual(['Bürohaus Lindenhof', 'Bodenbelag', trackById(useStack.getState().stack as never, LV).name]);
    expect(steps[2]?.getAttribute('aria-current')).toBe('location');
    expect(row.querySelector('[data-net-level-word]')?.textContent).toBe(`${TEXTS.transitMap.level}:`);
  });
});
