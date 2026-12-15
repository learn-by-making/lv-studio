// @vitest-environment jsdom
/**
 * The head line of every block's page (NF5a, Befund 19): the state as a word, ↻ (its word
 * „aktualisieren“ as accessible name and tooltip) and, while the Prüfpunkt is open, ◆ with „bestätigen“ —
 * no sentence; frozen, planned, a Workflow node, IN and OUT; and that the pages carry it at the top.
 */
import { useRunProgress, useStore } from '@lv-studio/app-state';
import { blockAt, type RunReport, type Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { BlockHead } from './block-head.js';

const t = TEXTS.refresh;

const workflow: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    { id: 'eingang', definition: 'eingang', config: {} },
    {
      id: 'wf-mengen',
      definition: 'workflow',
      label: 'Mengen',
      config: {
        workflow: {
          id: 'i',
          name: 'Mengen',
          blocks: [
            { id: 'raum', definition: 'liste', config: { listType: 'raeume' } },
            { id: 'flg', definition: 'flaechengewerke', config: {} },
            { id: 'qp', definition: 'qualitaetspruefung', config: {} },
          ],
          connections: [{ from: 'raum', to: 'flg', fromPort: 'list', toPort: 'list' }],
        },
      },
    },
  ],
  connections: [],
};

const report: RunReport = {
  ran: ['wf-mengen/raum', 'wf-mengen/flg'],
  skipped: [],
  cyclic: false,
  outputs: new Map<string, Record<string, unknown[]>>([
    ['wf-mengen/raum', { list: [{ id: 'R1', name: 'Flur' }] }],
    ['wf-mengen/flg', { positions: [] }],
  ]),
};

const generateLv = vi.fn(async (_o?: { target?: string; showProgress?: boolean }) => {});
const draw = (rid: string, refresh?: boolean) =>
  render(
    <DesignFrame value={BARE}>
      <BlockHead rid={rid} {...(refresh === undefined ? {} : { refresh })} />
    </DesignFrame>,
  );
const head = (rid: string) =>
  document.querySelector(`[data-block-head="${rid}"]`) as HTMLElement | null;
const withBlock = (id: string, patch: Record<string, unknown>): Workflow => {
  const node = workflow.blocks[1];
  const inner = (node?.config.workflow ?? {}) as Workflow;
  return {
    ...workflow,
    blocks: [
      workflow.blocks[0] as Workflow['blocks'][number],
      {
        ...(node as Workflow['blocks'][number]),
        config: {
          workflow: {
            ...inner,
            blocks: inner.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
          },
        },
      },
    ],
  };
};

beforeEach(() => {
  generateLv.mockClear();
  useRunProgress.setState({ progress: null, target: null });
  useStore.setState({
    workflow,
    kitPath: ['wf-mengen'],
    runReport: report,
    runFingerprints: null,
    generateLv,
  });
});
afterEach(cleanup);

describe('the head line of a block’s page', () => {
  it('says the state in a word and has ↻, which updates this block by its report id', () => {
    draw('wf-mengen/raum');
    const line = head('wf-mengen/raum');
    expect(line?.getAttribute('data-state')).toBe('gut');
    expect(line?.querySelector('[data-block-head-state]')?.textContent).toBe(
      `${TEXTS.node.sign.gut} ${TEXTS.node.tier.gut}`,
    );
    const button = screen.getByRole('button', { name: t.refreshNow });
    expect(button.textContent).toBe(t.refreshSign);
    expect(button.getAttribute('data-block-head-refresh')).toBe('wf-mengen/raum');
    fireEvent.click(button);
    expect(generateLv).toHaveBeenCalledWith({ target: 'wf-mengen/raum', showProgress: true });
    // No Prüfpunkt: no „bestätigen“; no sentence on the line.
    expect(screen.queryByRole('button', { name: t.confirmCheckpoint })).toBeNull();
    expect(line?.querySelector('p')).toBeNull();
  });

  it('an open Prüfpunkt: ◆ with its word and „bestätigen“, which confirms it; confirmed it stays as ◆✓', () => {
    useStore.setState({ workflow: withBlock('raum', { checkpoint: {} }) });
    draw('wf-mengen/raum');
    draw('wf-mengen/flg');
    expect(
      head('wf-mengen/raum')?.querySelector('[data-block-head-checkpoint="open"]')?.textContent,
    ).toBe(`${t.checkpointSign} ${t.checkpointOpenWord}`);
    // Behind it the next block is „ungeprüft“.
    expect(head('wf-mengen/flg')?.querySelector('[data-block-head-unchecked]')?.textContent).toBe(
      t.unchecked,
    );
    const confirm = screen.getByRole('button', { name: t.confirmCheckpoint });
    expect(confirm.textContent).toBe(t.confirm);
    fireEvent.click(confirm);
    expect(
      blockAt(useStore.getState().workflow, 'wf-mengen/raum')?.checkpoint?.confirmed?.basis,
    ).toBeTruthy();
    expect(
      head('wf-mengen/raum')?.querySelector('[data-block-head-checkpoint="confirmed"]')
        ?.textContent,
    ).toBe(`${t.checkpointConfirmedSign} ${t.checkpointConfirmedWord}`);
    expect(screen.queryByRole('button', { name: t.confirmCheckpoint })).toBeNull();
  });

  it('result held: the pin with „festgehalten“, ↻ disabled with the reason in its tooltip', () => {
    useStore.setState({ workflow: withBlock('raum', { frozen: true }) });
    draw('wf-mengen/raum');
    const held = head('wf-mengen/raum')?.querySelector('[data-block-head-frozen]');
    expect(held?.textContent?.trim()).toBe(t.frozenWord);
    expect(t.frozenWord).toBe('festgehalten');
    expect(held?.querySelector('svg[data-pin-sign]')).toBeTruthy();
    expect(held?.getAttribute('title')).toBe(t.frozen);
    const button = screen.getByRole('button', { name: t.refreshNow });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('title')).toBe(t.frozen);
    fireEvent.click(button);
    expect(generateLv).not.toHaveBeenCalled();
  });

  it('a planned block says „geplant“ and has no ↻', () => {
    draw('wf-mengen/qp');
    expect(head('wf-mengen/qp')?.querySelector('[data-block-head-state]')?.textContent).toContain(
      TEXTS.node.tier.geplant,
    );
    expect(screen.queryByRole('button', { name: t.refreshNow })).toBeNull();
  });

  it('nothing for IN, a Workflow node or a block not in the graph', () => {
    const { container } = render(
      <DesignFrame value={BARE}>
        <BlockHead rid="eingang" />
        <BlockHead rid="wf-mengen" />
        <BlockHead rid="wf-mengen/fehlt" />
      </DesignFrame>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('without its own ↻ (the main LV has its line „nicht aktuell“): only while the Prüfpunkt is open', () => {
    const { container } = draw('wf-mengen/raum', false);
    expect(container.innerHTML).toBe('');
    cleanup();
    useStore.setState({ workflow: withBlock('raum', { checkpoint: {} }) });
    draw('wf-mengen/raum', false);
    expect(screen.queryByRole('button', { name: t.refreshNow })).toBeNull();
    expect(screen.getByRole('button', { name: t.confirmCheckpoint })).toBeTruthy();
  });
});
