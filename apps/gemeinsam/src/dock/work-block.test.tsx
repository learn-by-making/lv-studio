// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { defaultWorkflow, WORK_BLOCKS } from '@lv-studio/workflow';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { KitGraph } from './graph.js';
import { surfaceTarget } from './level.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { stationPage } from './workflow-tabs.js';

/** The Arbeitsbaustein in the graph: „Oberfläche öffnen“ at its foot, double-click to its surface. */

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
  // The standard chain: Liste (Räume) → Flächengewerke → LV (the LVZ is an Arbeitsbaustein).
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
  it('only an Arbeitsbaustein carries „Oberfläche öffnen“ at its foot; the LV has the sign □ of its Art (Hauptbaustein); the marks stay in the head', () => {
    draw();
    const feet = [...document.querySelectorAll('[data-work-foot]')];
    expect(feet.length).toBe(1);
    const node = feet[0]?.closest('[data-node]');
    expect(node?.getAttribute('data-node')).toBe('lv');
    expect(feet[0]?.querySelector('[data-work-open]')?.textContent).toBe(t.openSurface);
    expect(node?.querySelector('[data-kn-kopf] [data-art-sign]')?.getAttribute('data-art-sign')).toBe('hauptbaustein');
    // ↻ and ⤓ are not at the foot: they keep their places in the node's head.
    expect(feet[0]?.querySelector('[data-node-marks], [data-result-download]')).toBeNull();
  });

  it('„Oberfläche öffnen“ and a double-click lead to its page; any block’s double-click does too', () => {
    draw();
    const want = surfaceTarget('lv');
    expect(want).toMatchObject({ kind: 'workflow', track: 's1' });
    fireEvent.click(document.querySelector('[data-work-open="lv"]') as HTMLElement);
    expect(targets).toEqual([want]);
    fireEvent.doubleClick(document.querySelector('[data-node="lv"]') as HTMLElement);
    expect(targets.length).toBe(2);
    fireEvent.doubleClick(document.querySelector('[data-node="flaechengewerke"]') as HTMLElement);
    expect(targets.length).toBe(3);
    expect(targets[2]).toEqual(surfaceTarget('flaechengewerke'));
    // A double-click on a port is the port's, not the node's.
    fireEvent.doubleClick(document.querySelector('[data-port-in="lv"]') as HTMLElement);
    expect(targets.length).toBe(3);
  });

  it('only a block with a page of its own is one: Übernehmen has none, so no button', () => {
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
