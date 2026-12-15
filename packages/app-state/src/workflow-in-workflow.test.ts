// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
  changeWorkflowAtPath,
  collapse,
  WORKFLOW_IN_WORKFLOW,
  WORKFLOW_NODE_ID,
  workflowAtPath,
  workflowInWorkflowProblem,
  workflowsInWorkflows,
} from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { nodeState } from './node-state.js';
import { projectNoticesNow } from './notices.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NE16.7, the grilling of 7 Dec 2026, Q40: a Workflow contains no Workflows. Every place that puts a Workflow
 * node somewhere asks `workflowInWorkflowProblem` and refuses with the German reason; a project that has one
 * from before opens as it is, is never changed, and its node says the rule.
 */

const engine = () => useStore.getState();
const st = () => useStack.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeNode: null, loaded: null, message: null });
  engine().newProject();
  useStore.setState({ kitPath: [] });
  st().newProject('2d', 'Kita Erlengrund', ['Bodenbelag']);
});

describe('a Workflow contains no Workflows (Q40)', () => {
  it('the rule: inside a Workflow never, beside the others yes, never around one', () => {
    expect(workflowInWorkflowProblem([])).toBeNull();
    expect(workflowInWorkflowProblem(['wf-texts'])).toBe(WORKFLOW_IN_WORKFLOW);
    expect(workflowInWorkflowProblem([], [{ id: 'w', definition: WORKFLOW_NODE_ID, config: {} }])).toBe(WORKFLOW_IN_WORKFLOW);
    expect(WORKFLOW_IN_WORKFLOW).toMatch(/^Ein Workflow enthält keine Workflows/);
  });

  it('inserting a Workflow node or collapsing inside a Workflow is refused with the reason; nothing changes', () => {
    engine().kitIn('wf-texts');
    expect(engine().kitPath).toEqual(['wf-texts']);
    const before = engine().workflow;
    expect(engine().addBlockToWorkflow(WORKFLOW_NODE_ID, { level: true })).toBe(WORKFLOW_IN_WORKFLOW);
    const inner = workflowAtPath(engine().workflow, ['wf-texts']).blocks.find((b) => b.definition !== 'eingang' && b.definition !== 'ausgang');
    if (!inner) throw new Error('kein Baustein im Workflow');
    expect(engine().kitCollapse([inner.id], 'Innen')).toBe(WORKFLOW_IN_WORKFLOW);
    expect(engine().workflow).toBe(before);
    // On the level of the Vergabeeinheit Workflows stand beside each other, as before; never collapsed into one.
    engine().kitOut(0);
    expect(engine().kitCollapse(['wf-texts'], 'Hülle')).toBe(WORKFLOW_IN_WORKFLOW);
  });

  it('a project from before that has one opens as it is, is not changed, and its node says the rule', async () => {
    const inner = workflowAtPath(engine().workflow, ['wf-texts']).blocks.find((b) => b.definition !== 'eingang' && b.definition !== 'ausgang');
    if (!inner) throw new Error('kein Baustein im Workflow');
    const r = collapse(workflowAtPath(engine().workflow, ['wf-texts']), [inner.id], 'Innen');
    if (!r.ok) throw new Error(r.reason);
    const old = changeWorkflowAtPath(engine().workflow, ['wf-texts'], () => r.workflow);
    useStore.setState({ workflow: old });
    expect(workflowsInWorkflows(old).map((f) => [f.path, f.block.id])).toEqual([[['wf-texts'], r.id]]);
    await engine().generateLv();
    // Still there after a run: reported, never moved or removed.
    expect(workflowsInWorkflows(engine().workflow).map((f) => f.block.id)).toEqual([r.id]);
    const z = nodeState({ workflow: workflowAtPath(engine().workflow, ['wf-texts']), report: engine().runReport, path: ['wf-texts'] }, r.id);
    expect(z.warnings.find((w) => w.kind === 'workflowImWorkflow')?.texts).toEqual([WORKFLOW_IN_WORKFLOW]);
    expect(['warnung', 'fehler', 'veraltet', 'wartet']).toContain(z.stage);
    // „Hinweise“ lists it as a Meldung to clear, at its node.
    expect(projectNoticesNow().tasks.find((t) => t.lines?.includes(WORKFLOW_IN_WORKFLOW))?.text).toBe('Innen');
    // A Workflow node on the level of the Vergabeeinheit says nothing of the kind.
    const top = nodeState({ workflow: engine().workflow, report: engine().runReport, path: [] }, 'wf-texts');
    expect(top.warnings.some((w) => w.kind === 'workflowImWorkflow')).toBe(false);
  });
});
