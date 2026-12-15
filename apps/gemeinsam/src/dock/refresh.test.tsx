// @vitest-environment jsdom
import { GRAPH_LOCKED_REASON, useGraphLock, useRunProgress, useStore } from '@lv-studio/app-state';
import { blockAt, type RunReport, type Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { NodeRefresh, NodeRefreshSettings, RefreshAllButton, switchCheckpoint } from './refresh.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { WorkflowTabs } from './workflow-tabs.js';

const t = TEXTS.refresh;

const workflow: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    { id: 'raum', definition: 'liste', config: { listType: 'raeume' } },
    {
      id: 'wf-mengen',
      definition: 'workflow',
      label: 'Mengen',
      config: {
        workflow: {
          id: 'i',
          name: 'Mengen',
          blocks: [{ id: 'flg', definition: 'flaechengewerke', config: {} }],
          connections: [],
        },
      },
    },
  ],
  connections: [{ from: 'raum', to: 'wf-mengen', fromPort: 'list', toPort: 'list' }],
};

const report: RunReport = {
  ran: ['raum', 'wf-mengen/flg'],
  skipped: [],
  cyclic: false,
  outputs: new Map<string, Record<string, unknown[]>>([
    ['raum', { list: [{ id: 'R1', name: 'Büro' }] }],
    ['wf-mengen/flg', { positions: [] }],
  ]),
};

const draw = (part: React.ReactNode) => render(<DesignFrame value={BARE}>{part}</DesignFrame>);
const generateLv = vi.fn(async (_o?: { target?: string; showProgress?: boolean }) => {});

beforeEach(() => {
  generateLv.mockClear();
  useRunProgress.setState({ progress: null, target: null });
  useStore.setState({ workflow, kitPath: [], runReport: null, runFingerprints: null, generateLv });
});
afterEach(cleanup);

describe('refresh at the node and in the head', () => {
  it('↻ says „erzeugen“ before the first run and refreshes up to the node by its report id', () => {
    useStore.setState({ kitPath: ['wf-mengen'] });
    draw(<NodeRefresh id="flg" />);
    const button = screen.getByRole('button', { name: t.createNode('Flächengewerke') });
    fireEvent.click(button);
    expect(generateLv).toHaveBeenCalledWith({ target: 'wf-mengen/flg', showProgress: true });
    cleanup();
    useStore.setState({ runReport: report });
    draw(<NodeRefresh id="flg" />);
    expect(screen.getByRole('button', { name: t.refreshNode('Flächengewerke') })).toBeTruthy();
  });

  it('a node whose result is held shows the pin instead of ↻; an open Prüfpunkt ◆ and „ungeprüft“ behind it', () => {
    useStore.setState({
      runReport: report,
      workflow: {
        ...workflow,
        blocks: workflow.blocks.map((b) => (b.id === 'raum' ? { ...b, frozen: true, checkpoint: {} } : b)),
      },
    });
    const { container } = draw(
      <>
        <NodeRefresh id="raum" />
        <NodeRefresh id="wf-mengen" />
      </>,
    );
    const held = screen.getByRole('img', { name: t.frozen });
    // The pin, a drawn sign in the ink of its place: no snowflake, no text sign.
    expect(held.querySelector('svg[data-pin-sign]')?.getAttribute('stroke')).toBe('currentColor');
    expect(held.textContent).toBe('');
    expect(container.querySelector('[data-node-refresh="raum"]')).toBeNull();
    expect(container.querySelector('[data-node-checkpoint="open"]')?.textContent).toBe(t.checkpointSign);
    expect(container.querySelector('[data-node-unchecked]')?.textContent).toBe(t.unchecked);
  });

  it('„alle aktualisieren“ runs everything; the bar shows how far a run is', () => {
    draw(<RefreshAllButton />);
    fireEvent.click(screen.getByRole('button', { name: t.refreshAllTitle }));
    expect(generateLv).toHaveBeenCalledWith({ showProgress: true });
    cleanup();
    useRunProgress.setState({ progress: { done: 3, total: 8, label: 'Raumliste' }, target: null });
    const { container } = draw(<RefreshAllButton />);
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('3');
    expect(screen.getByText(t.progress(3, 8))).toBeTruthy();
  });

  it('„Ergebnis festhalten“: the pin toggle directly beside ↻, pressed = festgehalten, said in its word; what it does in its tooltip', () => {
    useStore.setState({ runReport: report });
    const { container } = draw(<NodeRefreshSettings id="raum" />);
    expect(t.freeze).toBe('Ergebnis festhalten');
    const row = container.querySelector('[data-node-refresh-row="raum"]') as HTMLElement;
    const [refresh, hold] = [...row.querySelectorAll('button')];
    expect(refresh?.getAttribute('data-node-refresh-now-button')).toBe('raum');
    expect(hold).toBe(screen.getByRole('button', { name: t.freeze }));
    expect(hold?.getAttribute('data-node-hold')).toBe('off');
    expect(hold?.getAttribute('aria-pressed')).toBe('false');
    expect(hold?.querySelector('svg[data-pin-sign]')).toBeTruthy();
    expect(hold?.textContent?.trim()).toBe(t.freeze);
    // What it does is its tooltip, no sentence under it (NF8b).
    expect(hold?.getAttribute('title')).toBe(t.freezeHint);
    expect(container.textContent).not.toContain(t.freezeHint);
    fireEvent.click(hold as HTMLElement);
    expect(blockAt(useStore.getState().workflow, 'raum')?.frozen).toBe(true);
    const on = screen.getByRole('button', { name: t.freeze });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    expect(on.getAttribute('data-node-hold')).toBe('on');
    expect(on.textContent?.trim()).toBe(t.frozenWord);
    expect(on.getAttribute('title')).toBe(t.freezeHintOn);
    expect(container.querySelector('[data-node-frozen-since]')).toBeTruthy();
    // Pressed again: released.
    fireEvent.click(on);
    expect(blockAt(useStore.getState().workflow, 'raum')?.frozen).toBeFalsy();
    expect(container.textContent).not.toMatch(/einfrier|eingefroren/i);
  });

  it('„Ergebnis festhalten“ before any run is refused with its word', () => {
    const said: string[] = [];
    render(
      <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
        <NodeRefreshSettings id="raum" />
      </DesignFrame>,
    );
    fireEvent.click(screen.getByRole('button', { name: t.freeze }));
    expect(said).toEqual([t.freezeRefused]);
    expect(blockAt(useStore.getState().workflow, 'raum')?.frozen).toBeFalsy();
  });

  it('↻ in „Eigenschaften“ updates this Baustein through the node’s action; held, it is disabled with the reason', () => {
    useStore.setState({ runReport: report });
    draw(<NodeRefreshSettings id="raum" />);
    const button = screen.getByRole('button', { name: 'aktualisieren' });
    expect(button.textContent).toBe('↻');
    expect(button.hasAttribute('disabled')).toBe(false);
    // No reason, no tip (NF8c): the frame's button then shows its label as tooltip.
    expect(button.hasAttribute('title')).toBe(false);
    fireEvent.click(button);
    expect(generateLv).toHaveBeenCalledWith({ target: 'raum', showProgress: true });
    cleanup();
    generateLv.mockClear();
    useStore.setState({ workflow: { ...workflow, blocks: workflow.blocks.map((b) => (b.id === 'raum' ? { ...b, frozen: true } : b)) } });
    draw(<NodeRefreshSettings id="raum" />);
    const frozen = screen.getByRole('button', { name: 'aktualisieren' });
    expect(frozen.hasAttribute('disabled')).toBe(true);
    expect(frozen.getAttribute('title')).toBe(t.frozen);
    expect(document.querySelector('[data-node-refresh-now-reason]')?.textContent).toBe(t.frozen);
    fireEvent.click(frozen);
    expect(generateLv).not.toHaveBeenCalled();
  });

  it('a Baustein that cannot run: ↻ disabled with the node’s reason', () => {
    draw(<NodeRefreshSettings id="raum" cannotRun={TEXTS.node.inputMissing} />);
    expect(screen.getByRole('button', { name: 'aktualisieren' }).hasAttribute('disabled')).toBe(true);
    expect(document.querySelector('[data-node-refresh-now-reason]')?.textContent).toBe(TEXTS.node.inputMissing);
  });

  it('a planned Baustein never runs: no ↻ on its node and none in „Eigenschaften“, nothing to hold, only the words why', () => {
    useStore.setState({ workflow: { ...workflow, blocks: [...workflow.blocks, { id: 'qp', definition: 'qualitaetspruefung', config: {} }] } });
    draw(
      <>
        <NodeRefresh id="qp" />
        <NodeRefreshSettings id="qp" cannotRun={TEXTS.node.plannedSentence} never />
      </>,
    );
    expect(document.querySelector('[data-node-refresh="qp"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'aktualisieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: t.freeze })).toBeNull();
    expect(document.querySelector('[data-node-refresh-now-reason]')?.textContent).toBe(TEXTS.node.plannedSentence);
  });

  it('two areas, „Aktualisieren“ and „Prüfpunkt“; the Prüfpunkt is a real switch wherever the block is chosen, its state in the head’s words, „bestätigen“ the head’s button', () => {
    useStore.setState({ runReport: report });
    const { container } = draw(<NodeRefreshSettings id="raum" />);
    expect(container.querySelector('[data-node-refresh-settings]')?.getAttribute('aria-label')).toBe(t.settingsTitle);
    const area = container.querySelector('[data-node-checkpoint-settings]') as HTMLElement;
    expect(area.getAttribute('aria-label')).toBe(t.checkpointTitle);
    // No lock group and no tick of its own any more.
    expect(container.querySelector('[data-setting-group], [data-setting-lock-toggle]')).toBeNull();
    const sw = screen.getByRole('switch', { name: t.checkpoint });
    expect(area.contains(sw)).toBe(true);
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.getAttribute('title')).toBe(t.checkpointHint);
    fireEvent.click(sw);
    expect(blockAt(useStore.getState().workflow, 'raum')?.checkpoint).toEqual({});
    expect(area.querySelector('[data-node-checkpoint-state="open"]')?.textContent).toBe(`${t.checkpointSign} ${t.checkpointOpenWord}`);
    const confirm = screen.getByRole('button', { name: t.confirmCheckpoint });
    expect(confirm.textContent).toBe(t.confirm);
    expect(confirm.getAttribute('data-node-confirm')).toBe('raum');
    fireEvent.click(confirm);
    expect(blockAt(useStore.getState().workflow, 'raum')?.checkpoint?.confirmed?.basis).toBeTruthy();
    expect(area.querySelector('[data-node-checkpoint-state="confirmed"]')?.textContent).toBe(`${t.checkpointConfirmedSign} ${t.checkpointConfirmedWord}`);
    expect(area.querySelector('[data-node-checkpoint-by]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.confirmCheckpoint })).toBeNull();
    // Off again.
    fireEvent.click(screen.getByRole('switch', { name: t.checkpoint }));
    expect(blockAt(useStore.getState().workflow, 'raum')?.checkpoint).toBeFalsy();
  });

  it('while the graph is locked both switches are disabled with the lock’s reason and change nothing; „bestätigen“ stays', () => {
    useStore.setState({
      runReport: report,
      workflow: { ...workflow, blocks: workflow.blocks.map((b) => (b.id === 'raum' ? { ...b, checkpoint: {} } : b)) },
    });
    useGraphLock.getState().setLocked(true);
    try {
      draw(<NodeRefreshSettings id="raum" />);
      const sw = screen.getByRole('switch', { name: t.checkpoint });
      const hold = screen.getByRole('button', { name: t.freeze });
      for (const el of [sw, hold]) {
        expect(el.hasAttribute('disabled')).toBe(true);
        expect(el.getAttribute('title')).toBe(GRAPH_LOCKED_REASON);
      }
      // The shared actions refuse too, whoever calls them.
      switchCheckpoint('raum', false);
      expect(blockAt(useStore.getState().workflow, 'raum')?.checkpoint).toEqual({});
      expect(screen.getByRole('button', { name: t.confirmCheckpoint }).hasAttribute('disabled')).toBe(false);
    } finally {
      useGraphLock.getState().setLocked(false);
    }
  });

  it('a Workflow node has neither area', () => {
    const { container } = draw(<NodeRefreshSettings id="wf-mengen" />);
    expect(container.querySelector('[data-node-refresh-settings]')).toBeNull();
    expect(container.querySelector('[data-node-checkpoint-settings]')).toBeNull();
  });

  it('the tabs part draws without a stack (marks need an LV track)', () => {
    const { container } = draw(<WorkflowTabs />);
    expect(container.querySelector('[data-node-unchecked]')).toBeNull();
  });
});
