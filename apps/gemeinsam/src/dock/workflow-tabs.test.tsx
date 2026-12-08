// @vitest-environment jsdom
/**
 * The tabs and stations of the LV-Erstellung: one tab per Workflow node, the stations are its
 * blocks, a station goes to its page or to the general station view, „+ Workflow“ adds a kind and asks for
 * the connections, removing a workflow asks and refuses with a reason.
 */
import 'fake-indexeddb/auto';
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { WORKFLOW_KINDS } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { navigationNow, setNavigator } from './frame.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { LV_GRID, rememberStation, showLvGrid, standAt, StationBar, stationPage, WorkflowTabs } from './workflow-tabs.js';

const t = TEXTS.workflowTabs;
let jumps: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  jumps = [];
  unregister = setNavigator((target) => {
    jumps.push(target);
    if (target.kind === 'workflow') standAt(target);
  });
  useStore.getState().newProject();
  useStack.setState({ now: () => '2026-11-08T09:00:00.000Z' });
  useStack.getState().newProject('2d', 'Neu', ['Bodenbelag']);
});
afterEach(() => {
  unregister();
  cleanup();
});

const draw = () =>
  render(
    <DesignFrame value={BARE}>
      <WorkflowTabs />
      <StationBar />
    </DesignFrame>,
  );
const tabs = () => [...document.querySelectorAll('[data-workflow-tab]')];

describe('the workflow tabs of the LV-Erstellung', () => {
  it('a new project shows the seven workflows of Fassung 2 as tabs, the first open with its stations', () => {
    draw();
    expect(tabs().map((b) => b.querySelector('[data-tab-label]')?.textContent)).toEqual(WORKFLOW_KINDS.filter((k) => k.inNewProject).map((k) => k.label));
    expect(tabs()[0]?.getAttribute('aria-current')).toBe('page');
    expect([...document.querySelectorAll('[data-lv-station]')].map((s) => s.getAttribute('data-lv-station'))).toEqual(['liste-raeume', 'liste-tueren']);
  });

  it('a click on a tab opens that workflow; its stations follow, the Baukasten stands in it', async () => {
    draw();
    const texts = tabs().find((b) => b.textContent?.startsWith('Texte'));
    if (!texts) throw new Error('kein Reiter Texte');
    fireEvent.click(texts);
    expect(jumps.at(-1)).toMatchObject({ kind: 'workflow', node: 'wf-texts', station: null });
    expect(useStack.getState().activeNode).toBe('wf-texts');
    expect(useStore.getState().kitPath).toEqual(['wf-texts']);
    expect(await screen.findByRole('button', { name: /^Vorbemerkungen/ })).toBeTruthy();
  });

  it('a station leads to itself: its page, or without one the general station view — not the Baukasten (610 reversed)', () => {
    useStack.getState().openTrack('bodenbelag/lv-erstellung', ['wf-lv-assembly']);
    draw();
    fireEvent.click(document.querySelector('[data-lv-station="lv"]') as HTMLElement);
    expect(jumps.at(-1)).toMatchObject({ node: 'wf-lv-assembly', station: 'lv' });
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    fireEvent.click(document.querySelector('[data-lv-station="normverweise"]') as HTMLElement);
    expect(jumps.at(-1)).toMatchObject({ node: 'wf-lv-assembly', station: 'normverweise' });
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    expect(document.querySelector('[data-lv-station="normverweise"]')?.getAttribute('aria-current')).toBe('step');
    expect(stationPage('lv')).toBe(LV_GRID);
    expect(stationPage('liste')).toBe('liste-spalten');
    expect(stationPage('normverweise')).toBeNull();
  });

  it('the LV grid is the main LVZ of the Gewerk: its workflow opens, its station is shown', () => {
    useStack.getState().openTrack('bodenbelag/lv-erstellung', ['wf-texts']);
    rememberStation('bodenbelag/lv-erstellung#wf-lv-assembly', 'normverweise');
    expect(showLvGrid()).toBe(true);
    const nav = navigationNow();
    expect(nav?.active?.node).toBe('wf-lv-assembly');
  });

  it('„+ Workflow“ adds a kind as a node, opens it, and the proposals connect what fits', async () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: t.addLong }));
    fireEvent.click(document.querySelector('[data-workflow-kind="cost-check"]') as HTMLElement);
    expect(useStore.getState().workflow.blocks.some((b) => b.id === 'wf-cost-check')).toBe(true);
    expect(tabs().map((b) => b.getAttribute('data-workflow-tab'))).toContain('wf-cost-check');
    expect(useStack.getState().activeNode).toBe('wf-cost-check');
    const dialog = await screen.findByRole('dialog', { name: t.proposalsLong('Kostenabgleich') });
    expect(dialog.textContent).toContain('LV zusammenstellen');
    fireEvent.click(dialog.querySelector('[data-proposals-connect]') as HTMLElement);
    expect(useStore.getState().workflow.connections.some((c) => c.to === 'wf-cost-check')).toBe(true);
  });

  it('removing a workflow asks and names its wires; the only LVZ refuses with the reason', () => {
    useStack.getState().openTrack('bodenbelag/lv-erstellung', ['wf-output']);
    draw();
    fireEvent.click(document.querySelector('[data-workflow-remove]') as HTMLElement);
    expect(screen.getByRole('dialog', { name: t.remove }).textContent).toContain('Ein Kabel');
    fireEvent.click(document.querySelector('[data-workflow-remove-yes]') as HTMLElement);
    expect(useStore.getState().workflow.blocks.some((b) => b.id === 'wf-output')).toBe(false);
    cleanup();
    useStack.getState().openTrack('bodenbelag/lv-erstellung', ['wf-lv-assembly']);
    draw();
    fireEvent.click(document.querySelector('[data-workflow-remove]') as HTMLElement);
    expect(document.querySelector('[data-workflow-remove-yes]')).toBeNull();
    expect(screen.getByRole('dialog', { name: t.remove }).textContent).toContain('einzige LV');
    expect(useStore.getState().workflow.blocks.some((b) => b.id === 'wf-lv-assembly')).toBe(true);
  });
});
