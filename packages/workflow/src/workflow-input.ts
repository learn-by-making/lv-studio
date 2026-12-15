import type { PortKind } from './catalogue.js';
import { INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { readPlugs } from './plug.js';
import { adoptPlug, plugFileClear, portLabel, settlePlugs } from './plugs.js';
import { inputKinds, outputKinds } from './ports.js';
import { type BlockInstance, connect, connectionProblem, definitionOf, disconnect, innerWorkflow, instanceLabel, type Workflow } from './workflow.js';

/**
 * Another Workflow's output as the input of a Workflow (NE6.0, GLOSSARY „Eingang“): a plug of the IN
 * of the Workflow node `node` takes the OUT of another Workflow node on the same top level — the graph of
 * one Vergabeeinheit, so never one of another Vergabeeinheit. The choice is a wire on that top level,
 * the same wire the Baukasten draws one level up; `connectionProblem()` decides and gives the reason.
 * The Workflow's page (and „Eigenschaften“) chooses through these functions, without the Baukasten.
 *
 * A plug that has a kind (from a file or a cable) takes outputs of that kind only; a free plug takes
 * any kind and takes it from its first cable (`adoptPlug`), as a cable drawn in the Baukasten does.
 */

/** One output of another Workflow that a plug could take, with the reason when it cannot. */
export interface WorkflowOutputOffer {
  /** The other Workflow node. */
  from: string;
  /** Its name. */
  workflow: string;
  kind: PortKind;
  /** The name of its OUT plug of that kind. */
  output: string;
  /** Why the wire cannot be made (`connectionProblem()`, German), or null. */
  problem: string | null;
}

function nodeOn(root: Workflow, id: string): BlockInstance | undefined {
  return root.blocks.find((b) => b.id === id && b.definition === WORKFLOW_NODE_ID);
}

function inputOf(node: BlockInstance): BlockInstance | undefined {
  return innerWorkflow(node)?.blocks.find((b) => b.definition === INPUT_NODE_ID);
}

/** The plug `index` of the IN of `node`, or undefined. */
function plugAt(root: Workflow, node: string, index: number) {
  const n = nodeOn(root, node);
  const input = n ? inputOf(n) : undefined;
  return input ? readPlugs(input.config)[index] : undefined;
}

/** `root` with plug `index` of `node`'s IN ready for a cable of `kind`: its file given up, the kind taken. */
function plugReady(root: Workflow, node: string, index: number, kind: PortKind): { ok: true; workflow: Workflow } | { ok: false; reason: string } {
  const n = nodeOn(root, node);
  const input = n ? inputOf(n) : undefined;
  if (!n || !input) return { ok: false, reason: 'Dieser Workflow hat kein IN.' };
  const plug = readPlugs(input.config)[index];
  if (!plug) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
  // A plug that reads a file of the Ablage takes no cable: choosing a Workflow gives the file up.
  const freed = plug.source ? plugFileClear(root, [node], input.id, index) : root;
  return adoptPlug(freed, node, 'in', index, kind);
}

/**
 * Every output of the other Workflow nodes on the top level of `root` that plug `index` of `node`'s IN
 * could take, in the order of the nodes and their outputs; `problem` says why one cannot (a loop, a wire
 * that is there, …). A plug with a kind is offered only that kind.
 */
export function workflowOutputOffers(root: Workflow, node: string, index: number): WorkflowOutputOffer[] {
  const plug = plugAt(root, node, index);
  if (!plug) return [];
  const out: WorkflowOutputOffer[] = [];
  for (const other of root.blocks) {
    if (other.id === node || other.definition !== WORKFLOW_NODE_ID) continue;
    const def = definitionOf(other);
    for (const kind of def ? outputKinds(def) : []) {
      if (plug.kind && plug.kind !== kind) continue;
      const ready = plugReady(root, node, index, kind);
      const problem = ready.ok ? connectionProblem(ready.workflow, other.id, node, kind) : ready.reason;
      out.push({ from: other.id, workflow: instanceLabel(other), kind, output: portLabel(other, 'out', kind), problem });
    }
  }
  return out;
}

/** The Workflow nodes whose output plug `index` of `node`'s IN takes now (wires on the top level), in their order. */
export function workflowInputsFrom(root: Workflow, node: string, index: number): string[] {
  const plug = plugAt(root, node, index);
  if (!plug?.kind || plug.source) return [];
  return root.connections.filter((c) => c.to === node && c.toPort === plug.kind && nodeOn(root, c.from)).map((c) => c.from);
}

/**
 * Plug `index` of `node`'s IN takes the output `kind` of the Workflow node `from`: a file it held is
 * given up, a free plug takes the kind, the wire is made on the top level, and inside, when nothing
 * leaves IN on that kind yet, IN is wired into the first block that takes it and gets nothing of it
 * (as a file chosen on the page is). Refused with `connectionProblem()`'s reason.
 */
export function workflowInputTake(
  root: Workflow,
  node: string,
  index: number,
  from: string,
  kind: PortKind,
): { ok: true; workflow: Workflow } | { ok: false; reason: string } {
  const source = root.blocks.find((b) => b.id === from);
  if (!source) return { ok: false, reason: 'Diesen Workflow gibt es in dieser Vergabeeinheit nicht.' };
  if (source.definition !== WORKFLOW_NODE_ID) return { ok: false, reason: `„${instanceLabel(source)}“ ist kein Workflow.` };
  const ready = plugReady(root, node, index, kind);
  if (!ready.ok) return ready;
  const problem = connectionProblem(ready.workflow, from, node, kind);
  if (problem) return { ok: false, reason: problem };
  const wired = connect(ready.workflow, from, node, kind);
  return { ok: true, workflow: wireInside(wired, node, kind) };
}

/** Inside `node`: IN into the first block that takes `kind` and gets none of it, when no wire leaves IN on `kind`. */
function wireInside(root: Workflow, node: string, kind: PortKind): Workflow {
  const n = nodeOn(root, node);
  const inside = n ? innerWorkflow(n) : null;
  const input = n ? inputOf(n) : undefined;
  if (!n || !inside || !input) return root;
  if (inside.connections.some((c) => c.from === input.id && c.fromPort === kind)) return root;
  const target = inside.blocks.find((b) => {
    if (b.definition === INPUT_NODE_ID) return false;
    const def = definitionOf(b);
    return !!def && inputKinds(def).includes(kind) && !inside.connections.some((c) => c.to === b.id && c.toPort === kind);
  });
  if (!target) return root;
  const fresh = connect(inside, input.id, target.id, kind);
  return { ...root, blocks: root.blocks.map((b) => (b.id === node ? { ...b, config: { ...b.config, workflow: fresh } } : b)) };
}

/** Plug `index` of `node`'s IN gives up the output of `from` (every Workflow it takes, without `from`); a plug left without cable is free again. */
export function workflowInputDrop(root: Workflow, node: string, index: number, from?: string): Workflow {
  const plug = plugAt(root, node, index);
  if (!plug?.kind) return root;
  let wf = root;
  for (const f of workflowInputsFrom(root, node, index)) if (from === undefined || f === from) wf = disconnect(wf, f, node, plug.kind);
  return wf === root ? root : settlePlugs(wf);
}
