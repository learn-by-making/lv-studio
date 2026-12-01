// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { addTrack, createStack, trackById, workflowNodesOf } from '@lv-studio/stapel';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { setNavigator } from './frame.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';
import { TransitMapView } from './transit-map.js';
import { KIT_WINDOW_ID, TRANSIT_WINDOW_ID, WindowFrame } from './window-frame.js';

const t = TEXTS.transitMap;
let opened: string[] = [];
let jumps: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  opened = [];
  jumps = [];
  unregister = setNavigator((target) => {
    jumps.push(target);
  });
  const now = '2026-11-07T08:00:00.000Z';
  const r = addTrack(createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now }), { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  useStack.setState({ stack: r.stack, activeTrack: 'bodenbelag/lv-erstellung' });
  // The engine holds the open Spur's graph, as `load` puts it there; the Fahrplan reads it live.
  useStore.setState({ workflow: trackById(r.stack, 'bodenbelag/lv-erstellung').workflow, kitPath: [] });
});
afterEach(() => {
  unregister();
  cleanup();
});

const draw = () =>
  render(
    <DesignFrame value={BARE}>
      <TransitMapView onStation={(track, block) => opened.push(`${track}#${block}`)} onLine={(track) => opened.push(track)} />
    </DesignFrame>,
  );

describe('the Fahrplan of the open Gewerk', () => {
  it('shows only the open Gewerk, one line per workflow (the LV-Erstellung per Workflow node), project-wide apart, and a key of its shapes', () => {
    draw();
    const stack = useStack.getState().stack;
    const mine = stack?.tracks.filter((s) => s.trade === 'bodenbelag') ?? [];
    const keys = mine.flatMap((s) => {
      const nodes = workflowNodesOf(s);
      return nodes.length > 0 ? nodes.map((n) => `${s.id}#${n.id}`) : [s.id];
    });
    const drawn = [...document.querySelectorAll('[data-transit-area] [data-route-workflow]')].map((e) => e.getAttribute('data-route-workflow'));
    expect(drawn.sort()).toEqual(keys.sort());
    expect(document.querySelectorAll('[data-line]').length).toBe(keys.length);
    expect(document.querySelector('[data-route-workflow^="maler/"]')).toBeNull();
    expect(document.querySelector('[data-project-wide]')?.querySelectorAll('button').length).toBe(stack?.tracks.filter((s) => s.trade === null).length);
    // The key names every shape once, nothing more (station, Arbeitsbaustein, Knoten, Prüfpunkt, transfer, end).
    expect(screen.getByRole('group', { name: t.legend }).querySelectorAll('[data-key]').length).toBe(6);
  });

  it('the legend is drawn as before unless the layout closes it (`legend={false}`, the frame’s button „Legende“)', () => {
    render(
      <DesignFrame value={BARE}>
        <TransitMapView legend={false} onStation={() => undefined} onLine={() => undefined} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-transit-legend]')).toBeNull();
    expect(document.querySelector('[data-transit-area]')).not.toBeNull();
  });

  it('a run of workflows stays on one line: what „LV zusammenstellen“ feeds runs on in its row, the parallel ones step down', () => {
    draw();
    const top = (track: string) => (document.querySelector(`[data-route-workflow="${track}"] [data-route-name]`) as HTMLElement).style.top;
    const tops = new Set([...document.querySelectorAll('[data-transit-area] [data-route-name]')].map((e) => (e as HTMLElement).style.top));
    // Fewer rows than workflows: the map is not a staircase.
    expect(tops.size).toBeLessThan(document.querySelectorAll('[data-transit-area] [data-route-name]').length);
    // „LV zusammenstellen“ feeds Preise, Ausgabe and the Vergabe at once: one of them runs on in its row.
    const assembly = top('bodenbelag/lv-erstellung#wf-lv-assembly');
    expect(assembly).toBeTruthy();
    expect(['bodenbelag/lv-erstellung#wf-prices', 'bodenbelag/lv-erstellung#wf-output', 'bodenbelag/vergabe'].map(top)).toContain(assembly);
  });

  it('a block added in the Baukasten is a stop at once, before the Spur is written back', () => {
    draw();
    const stops = () => [...document.querySelectorAll('[data-route-workflow="bodenbelag/lv-erstellung#wf-texts"] [data-station]')].map((e) => e.getAttribute('data-station'));
    const before = stops();
    act(() => {
      useStore.getState().kitIn('wf-texts');
      useStore.getState().addBlockToWorkflow('mengencheck', { level: true });
    });
    const added = stops().filter((id) => !before.includes(id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/^mengencheck/);
    // The stack itself still has the old graph: nothing was saved.
    expect(useStack.getState().stack?.tracks.find((x) => x.id === 'bodenbelag/lv-erstellung')?.workflow).not.toBe(useStore.getState().workflow);
  });

  it('a click on a station with a page of its own goes to that page; the state is a word in its label', () => {
    draw();
    const mirror = document.querySelector('[data-route-workflow="bodenbelag/vergabe"] [data-station]') as HTMLElement;
    expect(mirror.getAttribute('aria-label')).toContain(TEXTS.node.tier.offen);
    fireEvent.click(mirror);
    expect(jumps[0]).toMatchObject({ kind: 'workflow', track: 'bodenbelag/vergabe', station: 'preisspiegel' });
    expect(opened.length).toBe(0);
    // In the LV-Erstellung a station is a block at its node: the LVZ leads to its page at the node …
    jumps = [];
    const lv = document.querySelector('[data-route-workflow="bodenbelag/lv-erstellung#wf-lv-assembly"] [data-station]') as HTMLElement;
    fireEvent.click(lv);
    expect(jumps[0]).toMatchObject({ kind: 'workflow', track: 'bodenbelag/lv-erstellung', node: 'wf-lv-assembly', station: lv.getAttribute('data-station') });
    expect(jumps[0]).not.toHaveProperty('kit');
    // … no stop of the LV-Erstellung leads into the Baukasten, with a page or without (610 reversed) …
    jumps = [];
    const stops = [...document.querySelectorAll('[data-route-workflow^="bodenbelag/lv-erstellung#"] [data-station]')] as HTMLElement[];
    expect(stops.length).toBeGreaterThan(3);
    for (const stop of stops) fireEvent.click(stop);
    expect(jumps).toHaveLength(stops.length);
    expect(jumps.filter((j) => 'kit' in j && j.kit)).toEqual([]);
    // … and a line's name leads to its tab.
    jumps = [];
    const texts = [...document.querySelectorAll('[data-route-workflow="bodenbelag/lv-erstellung#wf-texts"] [data-station]')];
    const vb = texts.find((e) => e.getAttribute('data-station')?.startsWith('vorbemerkungen')) as HTMLElement | undefined;
    if (vb) {
      fireEvent.click(vb);
      expect(jumps[0]).toMatchObject({ node: 'wf-texts', station: vb.getAttribute('data-station') });
    }
    jumps = [];
    fireEvent.click(document.querySelector('[data-route-workflow="bodenbelag/lv-erstellung#wf-texts"] [data-route-name]') as HTMLElement);
    expect(jumps[0]).toMatchObject({ kind: 'workflow', track: 'bodenbelag/lv-erstellung', node: 'wf-texts', station: null });
    expect(opened.length).toBe(0);
  });

  it('in its window, a click on a station or a line makes the Fahrplan small: what opened is not covered', () => {
    render(
      <DesignFrame value={BARE}>
        <WindowFrame id={TRANSIT_WINDOW_ID} title="Fahrplan" onClose={() => undefined}>
          <TransitMapView onStation={(track, block) => opened.push(`${track}#${block}`)} onLine={(track) => opened.push(track)} />
        </WindowFrame>
      </DesignFrame>,
    );
    const mode = () => document.querySelector(`[data-window="${TRANSIT_WINDOW_ID}"]`)?.getAttribute('data-window-mode');
    expect(mode()).toBe('float');
    fireEvent.click(document.querySelector('[data-route-workflow="bodenbelag/vergabe"] [data-station]') as HTMLElement);
    expect(jumps.length).toBe(1);
    expect(mode()).toBe('min');
    fireEvent.click(screen.getByRole('button', { name: TEXTS.window.restore }));
    expect(mode()).toBe('float');
    fireEvent.click(document.querySelector('[data-route-workflow="bodenbelag/lv-erstellung#wf-texts"] [data-route-name]') as HTMLElement);
    expect(mode()).toBe('min');
  });

  it('a stop with a page or a station view brings the page to the front: an open Baukasten window goes small', () => {
    render(
      <DesignFrame value={BARE}>
        <WindowFrame id={KIT_WINDOW_ID} title="Baukasten" onClose={() => undefined}>
          <p>Graph</p>
        </WindowFrame>
        <TransitMapView onStation={(track, block) => opened.push(`${track}#${block}`)} onLine={(track) => opened.push(track)} />
      </DesignFrame>,
    );
    const mode = () => document.querySelector(`[data-window="${KIT_WINDOW_ID}"]`)?.getAttribute('data-window-mode');
    expect(mode()).toBe('float');
    const stop = document.querySelector('[data-route-workflow="bodenbelag/lv-erstellung#wf-lv-assembly"] [data-station]') as HTMLElement;
    fireEvent.click(stop);
    expect(jumps[0]).toMatchObject({ node: 'wf-lv-assembly' });
    expect(jumps[0]).not.toHaveProperty('kit');
    expect(mode()).toBe('min');
    expect(opened).toEqual([]);
  });

  it('◇ and grey: a Prüfpunkt and „einfrieren“ show at the station', () => {
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('no stack');
    const track = stack.tracks.find((x) => x.id === 'bodenbelag/lv-erstellung');
    const node = track ? workflowNodesOf(track).find((n) => n.id === 'wf-lv-assembly') : undefined;
    const inner = node?.block.config.workflow as { blocks: { id: string; definition: string }[] } | undefined;
    const lv = inner?.blocks.find((b) => b.definition === 'lv');
    if (!track || !node || !inner || !lv) throw new Error('no LVZ');
    const marked = { ...inner, blocks: inner.blocks.map((b) => (b.id === lv.id ? { ...b, frozen: true, checkpoint: {} } : b)) };
    const workflow = { ...track.workflow, blocks: track.workflow.blocks.map((b) => (b.id === node.id ? { ...b, config: { ...b.config, workflow: marked } } : b)) };
    // Another Spur is open: the saved graph says it.
    useStack.setState({ stack: { ...stack, tracks: stack.tracks.map((x) => (x.id === track.id ? { ...x, workflow } : x)) }, activeTrack: 'bodenbelag/vergabe' });
    draw();
    const st = document.querySelector(`[data-route-workflow="bodenbelag/lv-erstellung#wf-lv-assembly"] [data-station="${lv.id}"]`);
    expect(st?.hasAttribute('data-frozen')).toBe(true);
    expect(st?.getAttribute('data-checkpoint')).toBe('set');
    expect(st?.hasAttribute('data-work-block')).toBe(true);
  });

  it('turned vertical it is an outline: phase › workflow › station', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: t.vertical }));
    expect(document.querySelector('[data-tree-phase-name]')).toBeTruthy();
    expect(document.querySelectorAll('[data-transit-tree] [data-tree-station]').length).toBeGreaterThan(0);
  });
});
