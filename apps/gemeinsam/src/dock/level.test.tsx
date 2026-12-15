// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { defaultWorkflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BlockPageWays, stationForBlock, WorkflowLevel } from './level.js';
import { NodeGeneral } from './node.js';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

/** The level line: connections added from inside, a block's page; no search over the levels (NF2). */

const t = TEXTS.level;
let said: string[] = [];

beforeEach(() => {
  said = [];
  useStore.getState().newProject();
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'ebene-test' }, kitPath: [] });
  useStack.setState({ stack: { tracks: [{ id: 's1', phase: 'mengen', trade: null }] } as never, activeTrack: 's1' });
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

const show = () =>
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
      <WorkflowLevel />
    </DesignFrame>,
  );

describe('WorkflowEbene (shared part)', () => {
  it('on the top level there is nothing to add a connection to', () => {
    expect(useStore.getState().kitPortAdd('eingang', 'list')).toMatch(/den Workflow über seinen Tab öffnen/);
  });

  it('draws no row of the choice: what can be done with chosen Bausteine is in their menu and in „Eigenschaften“ (14 Dec 2026)', () => {
    const { container } = show();
    expect(container.querySelector('[data-auswahl], input')).toBeNull();
    expect(container.textContent).not.toContain(t.openPage);
  });

  it('„Eigenschaften“ opens the page of a block inside a node like one on top; a block without a page shows no way', () => {
    const targets: NavTarget[] = [];
    const from = setNavigator((z) => {
      targets.push(z);
    });
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Gruppe');
    useStore.getState().kitIn('workflow');
    const ways = (id: string) =>
      render(
        <DesignFrame value={BARE}>
          <BlockPageWays id={id} />
        </DesignFrame>,
      );
    const { container } = ways('lv');
    fireEvent.click(container.querySelector('[data-seite-oeffnen="lv"]') as HTMLElement);
    expect(targets).toEqual([{ kind: 'workflow', phase: 'mengen', track: 's1', trade: null, station: 'mengen' }]);
    // Outside the LV track the page is the layout's own: it cannot stand in a window of its own.
    expect(container.querySelector('[data-page-window-open]')).toBeNull();
    from();
    cleanup();
    expect(ways('eingang').container.textContent).toBe('');
  });

  it('a Workflow chosen in the Baukasten: „Eigenschaften“ says how many Bausteine it holds and opens it up („aufklappen“)', () => {
    useStore.getState().kitCollapse(['flaechengewerke'], 'Flächen');
    const { container } = render(
      <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
        <NodeGeneral id="workflow" />
      </DesignFrame>,
    );
    expect(container.querySelector('[data-kp-innen]')?.textContent).toBe('1');
    expect(container.textContent).toContain(t.insideName);
    fireEvent.click(container.querySelector('[data-kp-aufklappen="workflow"]') as HTMLElement);
    expect(said).toEqual([t.expanded('Flächen')]);
    expect(useStore.getState().workflow.blocks.some((b) => b.id === 'flaechengewerke')).toBe(true);
  });

  it('has no search over the levels any more (NF2, 13 Dec 2026), with Workflow nodes too', () => {
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Gruppe');
    const { container } = show();
    expect(container.querySelector('[data-baustein-suche], [data-search-hits], [data-treffer], input')).toBeNull();
    expect(container.textContent).not.toContain('suchen');
  });

  it('inside a node the crumbs read „Projekt › Workflow › …“ on one line', () => {
    useStore.getState().kitCollapse(['flaechengewerke'], 'Flächen');
    useStore.getState().kitIn('workflow');
    const { container } = show();
    const head = container.querySelector('[data-level-head]') as HTMLElement;
    expect(head.querySelector('[data-level-crumbs]')?.textContent).toBe(`${TEXTS.projectGraph.crumb} › ${t.top} › Flächen`);
    expect(container.textContent).not.toContain(`${t.path}:`);
  });

  it('the Baukasten’s action stands last in the row, with only the crumb and with the crumbs of a node', () => {
    const action = <button type="button" data-bk-hinzufuegen="">Baustein</button>;
    const last = () => document.querySelector('[data-level-head]')?.lastElementChild;
    render(
      <DesignFrame value={BARE}>
        <WorkflowLevel action={action} />
      </DesignFrame>,
    );
    expect(last()?.matches('[data-bk-hinzufuegen]')).toBe(true);
    cleanup();
    useStore.getState().kitCollapse(['flaechengewerke'], 'Flächen');
    render(
      <DesignFrame value={BARE}>
        <WorkflowLevel action={action} />
      </DesignFrame>,
    );
    expect(last()?.matches('[data-bk-hinzufuegen]')).toBe(true);
    expect(last()?.previousElementSibling?.matches('[data-level-crumbs]')).toBe(true);
  });

  it('without nodes and without a selection on top it draws only the crumb up to the project', () => {
    const { container } = show();
    const crumb = container.querySelector('[data-project-crumb]');
    expect(container.textContent).toBe(crumb ? crumb.textContent : '');
    expect(container.querySelector('[data-pfad]')).toBeNull();
  });
});

describe('helpers', () => {
  it('a station only where the open Spur’s phase has it', () => {
    expect(stationForBlock('preisspiegel', 'vergabe')).toBe('preisspiegel');
    expect(stationForBlock('preisspiegel', 'mengen')).toBeNull();
    expect(stationForBlock('herstellertexte-neutralisieren', 'produkte')).toBe('neutralisieren');
    expect(stationForBlock('gibtsnicht', 'mengen')).toBeNull();
  });
});
