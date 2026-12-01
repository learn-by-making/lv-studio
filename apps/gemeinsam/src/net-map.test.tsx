// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { addTrack, createStack, netLayout, netLinesOf, trackById } from '@lv-studio/stapel';
import { FAMILIES, familyInfo } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { setNavigator } from './frame.js';
import { NetMapView } from './net-map.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';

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

const draw = (legend = false) =>
  render(
    <DesignFrame value={BARE}>
      <NetMapView legend={legend} onStation={(track, block) => opened.push(`${track}#${block}`)} />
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
    // Every piece of track and every plaque is one of the 14 families, named by `data-fam` like a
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
    expect([...legend.querySelectorAll('[data-key="line"]')].map((l) => l.textContent)).toEqual(used.map((f) => `${f}${familyInfo(f).name}`));
    expect(legend.querySelectorAll('[data-key="stop"]').length).toBe(5);
    cleanup();
    draw(false);
    expect(document.querySelector('[data-transit-legend]')).toBeNull();
  });
});
