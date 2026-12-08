// @vitest-environment jsdom
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { defaultWorkflow, workflowAtPath } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { searchBlock, stationForBlock, WorkflowLevel } from './level.js';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

/** The level line: connections added from inside, a block's page, search on every level. */

const t = TEXTS.level;
let said: string[] = [];
let chosen: string[] = [];

beforeEach(() => {
  said = [];
  chosen = [];
  useStore.getState().newProject();
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'ebene-test' }, kitPath: [] });
  useStack.setState({ stack: { tracks: [{ id: 's1', phase: 'mengen', trade: null }] } as never, activeTrack: 's1' });
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

const show = (selection: string[] = []) =>
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
      <WorkflowLevel selection={selection} onSelectionClear={() => undefined} onChoose={(id) => chosen.push(id)} />
    </DesignFrame>,
  );

describe('WorkflowEbene (shared part)', () => {
  it('on the top level there is nothing to add a connection to', () => {
    expect(useStore.getState().kitPortAdd('eingang', 'list')).toMatch(/erst hineinsteigen/);
  });

  it('opens the page of a block inside a node like one on top, and says when a block has none', () => {
    const targets: NavTarget[] = [];
    const from = setNavigator((z) => {
      targets.push(z);
    });
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Gruppe');
    useStore.getState().kitIn('workflow');
    show(['lv']);
    fireEvent.click(screen.getByText(t.openPage));
    expect(targets).toEqual([{ kind: 'workflow', phase: 'mengen', track: 's1', trade: null, station: 'mengen' }]);
    from();
    cleanup();
    show(['eingang']);
    expect(screen.getByText(t.noPage)).toBeTruthy();
  });

  it('a search finds a block inside a node and steps there', () => {
    useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Gruppe');
    show();
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: 'leistungsverz' } });
    const hit = document.querySelector('[data-treffer="workflow/lv"]') as HTMLElement;
    expect(hit.textContent).toBe('Leistungsverzeichnis (Workflow › Gruppe)');
    fireEvent.click(hit);
    expect(useStore.getState().kitPath).toEqual(['workflow']);
    expect(chosen).toEqual(['lv']);
    expect(said.at(-1)).toBe(t.jumped('Leistungsverzeichnis', 'Gruppe'));
  });

  it('inside a node the crumbs read „Projekt › Workflow › …“ and share one line with the search', () => {
    useStore.getState().kitCollapse(['flaechengewerke'], 'Flächen');
    useStore.getState().kitIn('workflow');
    const { container } = show();
    const head = container.querySelector('[data-level-head]') as HTMLElement;
    expect(head.querySelector('[data-level-crumbs]')?.textContent).toBe(`${TEXTS.projectGraph.crumb} › ${t.top} › Flächen`);
    expect(head.querySelector('[data-baustein-suche]')).toBeTruthy();
    expect(container.textContent).not.toContain(`${t.path}:`);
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

  it('the search leaves out a node’s Eingang and Ausgang and finds by name on every level', () => {
    useStore.getState().kitCollapse(['flaechengewerke'], 'Flächen');
    const w = useStore.getState().workflow;
    expect(searchBlock(w, 'gang')).toEqual([]);
    expect(searchBlock(w, '  ').length).toBe(0);
    expect(searchBlock(w, 'fläche').map((f) => f.block.id)).toEqual(['workflow', 'flaechengewerke']);
    expect(workflowAtPath(w, ['workflow']).blocks.some((b) => b.id === 'flaechengewerke')).toBe(true);
  });
});
