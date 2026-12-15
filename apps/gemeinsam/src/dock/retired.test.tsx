// @vitest-environment jsdom
/**
 * Retired Bausteine and the retired kind „Übergeordnete Positionen“: offered nowhere
 * on screen — Übersicht, create dialog, „+ Workflow“, the add path — and in a project that has them,
 * their node, station view and the kind's page say „wird nicht mehr angeboten“ with the reason.
 */
import 'fake-indexeddb/auto';
import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { addBlock, addWorkflowKindWired, blockById, emptyWorkflow, FAMILIES, workflowKind } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CreateDialog } from './create.js';
import { DesignFrame } from '../controls/design.js';
import { navigationNow, setNavigator } from './frame.js';
import { KitOverview } from './kit-overview.js';
import { addBlockNow, setMotor } from '../motor.js';
import { NodeHelp, RetiredNote } from './node.js';
import { StationView } from './station-view.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { KindRetiredNote, standAt, WorkflowTabs } from './workflow-tabs.js';

const RETIRED = ['baustelleneinrichtung', 'geruest', 'stundenlohn'];
let said: string[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  said = [];
  setMotor({
    reportMessage: (x) => said.push(x),
    recalculate: async () => undefined,
    projectEnsure: () => undefined,
    openProjectFile: async () => undefined,
    lvChanged: () => undefined,
    fileQuestions: () => undefined,
  });
  unregister = setNavigator((target: NavTarget) => {
    if (target.kind === 'workflow') standAt(target);
  });
  useStore.getState().newProject();
  useStack.setState({ now: () => '2026-11-18T09:00:00.000Z' });
});
afterEach(() => {
  unregister();
  cleanup();
});

const frame = (children: React.ReactNode) => render(<DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>{children}</DesignFrame>);

/** A project saved before the retirement: the Rohbau LV-Erstellung with a node of the retired kind. */
function oldProject(): void {
  useStack.getState().newProject('2d', 'Alt', ['Rohbau']);
  useStack.getState().openTrack('rohbau/lv-erstellung');
  useStore.setState({ workflow: addWorkflowKindWired(useStore.getState().workflow, 'overarching').workflow });
  useStack.getState().zurueckschreiben();
}

describe('a retired block is offered nowhere on screen', () => {
  it('the Baukasten-Übersicht has no tile of it in any family', () => {
    useStore.setState({ workflow: addBlock(emptyWorkflow('Test'), 'raumliste').workflow, kitPath: [] });
    frame(<KitOverview />);
    const seen = new Set<string>();
    for (const f of FAMILIES) {
      const tab = document.querySelector(`[data-bk-tab="${f.code}"]`) as HTMLElement | null;
      if (!tab) continue;
      act(() => tab.click());
      for (const x of document.querySelectorAll('[data-bk-kachel]')) seen.add(x.getAttribute('data-bk-kachel') ?? '');
    }
    expect(seen.has('leistungsfaecher')).toBe(true);
    for (const id of RETIRED) expect(seen.has(id), id).toBe(false);
  });

  it('the create dialog has no candidate of it', () => {
    useStore.setState({ workflow: addBlock(emptyWorkflow('Test'), 'raumliste').workflow, kitPath: [] });
    frame(<CreateDialog port={{}} onClose={() => undefined} />);
    expect(document.querySelector('[data-kandidat="leistungsfaecher"]')).not.toBeNull();
    for (const id of RETIRED) expect(document.querySelector(`[data-kandidat="${id}"]`), id).toBeNull();
  });

  it('adding one is refused with the reason, on the shared path and in the store; the graph stays as it was', async () => {
    useStore.setState({ workflow: addBlock(emptyWorkflow('Test'), 'raumliste').workflow, kitPath: [] });
    const before = useStore.getState().workflow;
    for (const id of RETIRED) {
      const reason = `„${blockById(id)?.name}“ wird nicht mehr angeboten: ${blockById(id)?.retiredReason}`;
      expect(await addBlockNow(id), id).toBe(reason);
      expect(useStore.getState().addBlockToWorkflow(id), id).toBe(reason);
    }
    expect(useStore.getState().workflow).toBe(before);
  });

  it('„+ Workflow“ offers every kind but „Übergeordnete Positionen“', () => {
    useStack.getState().newProject('2d', 'Neu', ['Rohbau']);
    frame(<WorkflowTabs />);
    fireEvent.click(screen.getByRole('button', { name: TEXTS.workflowTabs.addLong }));
    const kinds = [...document.querySelectorAll('[data-workflow-kind]')].map((x) => x.getAttribute('data-workflow-kind'));
    expect(kinds).toHaveLength(13);
    expect(kinds).not.toContain('overarching');
    expect(kinds).toContain('templates');
  });
});

describe('a project that has them keeps them, and says once that they are no longer offered', () => {
  it('the node of the kind keeps its tab; its page says so once, with the reason', () => {
    oldProject();
    frame(<WorkflowTabs />);
    const tab = document.querySelector('[data-workflow-tab="wf-overarching"]');
    expect(tab?.querySelector('[data-tab-label]')?.textContent).toBe('Übergeordnete Positionen');
    cleanup();
    frame(
      <>
        <KindRetiredNote node="wf-overarching" />
        <KindRetiredNote node="wf-texts" />
      </>,
    );
    const notes = [...document.querySelectorAll('[data-retired="kind"]')];
    expect(notes).toHaveLength(1);
    expect(notes[0]?.textContent).toBe(TEXTS.workflowTabs.kindRetired('Übergeordnete Positionen'));
    expect(notes[0]?.getAttribute('title')).toBe(TEXTS.workflowTabs.kindRetiredTip(workflowKind('overarching').retired?.reason ?? ''));
  });

  it('its stations are the three blocks; the station view and the node’s help carry the note, a sign and words', () => {
    oldProject();
    useStack.getState().openTrack('rohbau/lv-erstellung', ['wf-overarching']);
    const w = navigationNow()?.workflows.find((x) => x.node === 'wf-overarching');
    expect(w?.stations.map((s) => s.definition).sort()).toEqual(['baustelleneinrichtung', 'geruest', 'stundenlohn']);
    const station = w?.stations.find((s) => s.definition === 'geruest');
    if (!w || !station) throw new Error('keine Station Gerüst');
    frame(<StationView workflow={w} station={station} />);
    const note = document.querySelector('[data-station-view] [data-retired]');
    // The state in a sign and a word; the reason and that it stays are its tooltip (NF8b).
    expect(note?.textContent).toBe(`${TEXTS.node.retiredSign} ${TEXTS.node.retiredWord}`);
    expect(note?.getAttribute('title')).toBe(TEXTS.node.retired(blockById('geruest')?.retiredReason ?? ''));
    cleanup();
    useStore.setState({ kitPath: ['wf-overarching'] });
    frame(<NodeHelp id={station.id} />);
    expect(document.querySelector('[data-kp-hilfe-text] [data-retired]')?.getAttribute('title')).toContain('Wird nicht mehr angeboten');
  });

  it('a block that is offered carries no note', () => {
    frame(<RetiredNote definition="leistungsfaecher" />);
    expect(document.querySelector('[data-retired]')).toBeNull();
  });
});
