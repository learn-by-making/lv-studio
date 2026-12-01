// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { defaultWorkflow, WORK_BLOCKS } from '@lv-studio/workflow';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { setNavigator } from './frame.js';
import { KitGraph } from './graph.js';
import { surfaceTarget } from './level.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';
import { stationPage } from './workflow-tabs.js';

/** The Arbeitsbaustein in the graph: a title bar, „Oberfläche öffnen“, double-click to its surface. */

const t = TEXTS.node;
let said: string[] = [];
let targets: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  said = [];
  targets = [];
  unregister = setNavigator((z) => {
    targets.push(z);
  });
  useStore.getState().newProject();
  // The standard chain: Raumliste → Flächengewerke → LV (the LVZ is an Arbeitsbaustein).
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'arbeit-test' }, kitPath: [] });
  useStack.setState({ stack: { tracks: [{ id: 's1', phase: 'mengen', trade: null }] } as never, activeTrack: 's1' });
});
afterEach(() => {
  unregister();
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

const draw = () =>
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
      <KitGraph />
    </DesignFrame>,
  );

describe('the Arbeitsbaustein in the Baukasten', () => {
  it('only an Arbeitsbaustein carries the title bar with ▢ and „Oberfläche öffnen“; the marks stay on the border', () => {
    draw();
    const bars = [...document.querySelectorAll('[data-work-bar]')];
    expect(bars.length).toBe(1);
    expect(bars[0]?.closest('[data-node]')?.getAttribute('data-node')).toBe('lv');
    expect(bars[0]?.querySelector('[data-work-sign]')?.textContent).toBe(t.workSign);
    expect(bars[0]?.querySelector('[data-work-open]')?.textContent).toBe(t.openSurface);
    // ↻ and ⤓ are not inside the bar: they keep their places on the node's border.
    expect(bars[0]?.querySelector('[data-node-marks], [data-result-download]')).toBeNull();
  });

  it('„Oberfläche öffnen“ and a double-click lead to its page; any block’s double-click does too', () => {
    draw();
    const want = surfaceTarget('lv');
    expect(want).toMatchObject({ kind: 'workflow', track: 's1' });
    fireEvent.click(document.querySelector('[data-work-open="lv"]') as HTMLElement);
    expect(targets).toEqual([want]);
    fireEvent.doubleClick(document.querySelector('[data-node="lv"]') as HTMLElement);
    expect(targets.length).toBe(2);
    fireEvent.doubleClick(document.querySelector('[data-node="raumliste"]') as HTMLElement);
    expect(targets.length).toBe(3);
    expect(targets[2]).toEqual(surfaceTarget('raumliste'));
    // A double-click on a port is the port's, not the node's.
    fireEvent.doubleClick(document.querySelector('[data-port-in="lv"]') as HTMLElement);
    expect(targets.length).toBe(3);
  });

  it('only a block with a page of its own is one: Übernehmen und bewerten has none, so no bar', () => {
    for (const id of WORK_BLOCKS) expect(stationPage(id), id).not.toBeNull();
    useStore.getState().addBlockToWorkflow('uebernehmen-bewerten');
    const id = useStore.getState().workflow.blocks.find((b) => b.definition === 'uebernehmen-bewerten')?.id ?? '';
    expect(surfaceTarget(id)).toBeNull();
    draw();
    expect(document.querySelector(`[data-work-open="${id}"]`)).toBeNull();
    // A double-click opens its node window, where its settings are, without a word about a surface.
    fireEvent.doubleClick(document.querySelector(`[data-node="${id}"]`) as HTMLElement);
    expect(targets.length).toBe(0);
    expect(said).toEqual([]);
    expect(document.querySelector('[data-knoten-parameter]')).toBeTruthy();
  });
});
