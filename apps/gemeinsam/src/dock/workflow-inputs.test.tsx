// @vitest-environment jsdom
/**
 * NE6.0: on a Workflow's page, without the Baukasten, a plug of its IN takes another Workflow's output;
 * the choice is the wire one level up that the Baukasten shows, `connectionProblem()` decides what is
 * offered, a plug with several Workflows lists each to give up.
 */
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { levelView, workflowKindOf } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { WorkflowInputs } from './workflow-inputs.js';

const t = TEXTS.workflowTabs;

beforeEach(() => {
  useStore.getState().newProject();
  useStack.setState({ now: () => '2026-11-08T09:00:00.000Z' });
  useStack.getState().newProject('2d', 'Neu', ['Bodenbelag']);
});
afterEach(() => cleanup());

const nodeOf = (kind: string) => useStore.getState().workflow.blocks.find((b) => workflowKindOf(b) === kind)?.id ?? '';
const draw = (node: string) =>
  render(
    <DesignFrame value={BARE}>
      <WorkflowInputs node={node} />
    </DesignFrame>,
  );
const select = (i: number) => document.querySelector(`[data-workflow-input="${i}"] select`) as HTMLSelectElement;

describe('a Workflow’s inputs without the Baukasten (NE6.0)', () => {
  it('an added Workflow takes the LV of „LV zusammenstellen“ on its page: the same wire the Baukasten draws one level up', () => {
    const added = useStack.getState().workflowAddDefault('preise-schaetzen');
    if (!added.ok) throw new Error(added.reason);
    const assembly = nodeOf('lv-assembly');
    draw(added.id);
    const options = [...select(0).options].map((o) => o.textContent);
    expect(options[0]).toBe(t.inputNone);
    expect(options).toContain(t.inputFromWorkflow('LV zusammenstellen', 'LV'));
    // Not offered: a Workflow whose output is no LV, and itself.
    expect(options.some((o) => o?.includes('„Mengen“'))).toBe(false);
    const value = [...select(0).options].find((o) => o.textContent === t.inputFromWorkflow('LV zusammenstellen', 'LV'))?.value ?? '';
    act(() => void fireEvent.change(select(0), { target: { value } }));
    const top = levelView(useStore.getState().workflow, []);
    expect(top.wires.some((w) => w.from === assembly && w.to === added.id)).toBe(true);
    // The stack has it too (tabs, Fahrplan and the Projekt-Browser read it).
    expect(select(0).value).toBe(value);
    // „keine Quelle“ gives it up again.
    act(() => void fireEvent.change(select(0), { target: { value: '' } }));
    expect(levelView(useStore.getState().workflow, []).wires.some((w) => w.from === assembly && w.to === added.id)).toBe(false);
  });

  it('NE14: a plug with a Datenart is offered only the files of the Ablage of that Datenart, and its Rolle is chosen here', async () => {
    const added = useStack.getState().workflowAddDefault('preise-schaetzen');
    if (!added.ok) throw new Error(added.reason);
    // Two files of the Ablage, loaded at another Workflow's IN: a table (a Liste) and an offer (an LV).
    const planning = nodeOf('planning');
    for (const file of [
      { name: 'Raumliste_erfunden.csv', inhalt: 'Raum;Fläche\nR1;10\n' },
      { name: 'Angebot_erfunden.X84', inhalt: '<GAEB></GAEB>' },
    ]) {
      expect(await useStore.getState().nodeFileAdd([planning], file)).toBeNull();
    }
    draw(added.id);
    const options = [...select(0).options].map((o) => o.textContent);
    expect(options).toContain(TEXTS.node.plugFile('Angebot_erfunden.X84'));
    expect(options).not.toContain(TEXTS.node.plugFile('Raumliste_erfunden.csv'));
    // The Rolle: none at first, then chosen from the four words.
    const role = document.querySelector('[data-workflow-input-role="0"] select') as HTMLSelectElement;
    expect([...role.options].map((o) => o.textContent)).toEqual(['Standard', 'Ausschreibungs-LV', 'Angebot', 'Vorlagen-LV', 'Vergleichs-LV']);
    expect(role.value).toBe('');
    expect(role.title).toBe(TEXTS.node.plugRoleTip);
    act(() => void fireEvent.change(role, { target: { value: 'ausschreibung' } }));
    const node = useStore.getState().workflow.blocks.find((b) => b.id === added.id);
    const inner = (node?.config.workflow as { blocks: { definition: string; config: { plugs?: { role?: string }[] } }[] } | undefined)?.blocks.find((b) => b.definition === 'eingang');
    expect(inner?.config.plugs?.[0]?.role).toBe('ausschreibung');
  });

  it('a plug that takes two Workflows lists both, each to give up, and offers no third that would not fit', () => {
    const assembly = nodeOf('lv-assembly');
    draw(assembly);
    const many = document.querySelectorAll('[data-workflow-input-from]');
    expect([...many].map((m) => m.getAttribute('data-workflow-input-from'))).toEqual([nodeOf('positions'), nodeOf('quantities')]);
    const drop = document.querySelector(`[data-workflow-input-drop="${nodeOf('positions')}"]`) as HTMLElement;
    act(() => void fireEvent.click(drop));
    expect(useStore.getState().workflow.connections.some((c) => c.from === nodeOf('positions') && c.to === assembly)).toBe(false);
    expect(useStore.getState().workflow.connections.some((c) => c.from === nodeOf('quantities') && c.to === assembly)).toBe(true);
  });
});
