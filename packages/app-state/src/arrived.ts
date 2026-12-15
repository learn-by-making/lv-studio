/**
 * What arrived on the wires into a block in the last run: the values a block's page
 * shows next to its own settings — the Positionsliste and the calculated positions of „Mengen
 * zuordnen“, the table on the wire into „Listen → LV“.
 *
 * Read from the run report only; nothing runs. The report keeps the outputs of the blocks that ran,
 * keyed by report id, but not those of the pass-through nodes: an Eingang hands on what reached its
 * Workflow node from outside, a Workflow node what reached its Ausgang inside. Both are followed here,
 * wire by wire, the way `runWorkflow` carried them (`inputsFor`: only what a wire carries, from port to
 * the same port).
 */
import {
  type Bundle,
  innerWorkflow,
  INPUT_NODE_ID,
  OUTPUT_NODE_ID,
  type PortKind,
  readPlugs,
  reportId,
  withPlugRole,
  WORKFLOW_NODE_ID,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';

/** How deep nodes may sit inside each other before the walk stops (a guard, not a rule). */
const DEPTH = 12;

function outputOf(
  root: Workflow,
  outputs: ReadonlyMap<string, Bundle>,
  path: readonly string[],
  from: string,
  port: PortKind,
  depth: number,
): unknown[] {
  if (depth > DEPTH) return [];
  const level = workflowAtPath(root, path);
  const block = level.blocks.find((b) => b.id === from);
  if (!block) return [];
  if (block.definition === INPUT_NODE_ID) {
    if (path.length === 0) return [];
    const values = gather(root, outputs, path.slice(0, -1), path.at(-1) as string, depth + 1)[port] ?? [];
    // NE14: what came in from outside carries the Rolle of the plug that takes it, as in the run.
    const role = readPlugs(block.config).find((p) => p.kind === port && !p.source)?.role;
    return role ? withPlugRole(values, role) : values;
  }
  if (block.definition === WORKFLOW_NODE_ID) {
    const inside = innerWorkflow(block);
    if (!inside) return [];
    return inside.blocks
      .filter((b) => b.definition === OUTPUT_NODE_ID)
      .flatMap((b) => gather(root, outputs, [...path, from], b.id, depth + 1)[port] ?? []);
  }
  return outputs.get(reportId(path, from))?.[port] ?? [];
}

function gather(
  root: Workflow,
  outputs: ReadonlyMap<string, Bundle>,
  path: readonly string[],
  id: string,
  depth: number,
): Bundle {
  const level = workflowAtPath(root, path);
  const found: Bundle = {};
  for (const c of level.connections) {
    if (c.to !== id || c.fromPort !== c.toPort) continue;
    const values = outputOf(root, outputs, path, c.from, c.fromPort, depth);
    if (values.length > 0) found[c.toPort] = [...(found[c.toPort] ?? []), ...values];
  }
  return found;
}

/**
 * The values that reached block `rid` (a report id, `wf-x/id`) in the last run, by port. Empty when
 * nothing ran or nothing is wired.
 */
export function arrivedAt(
  root: Workflow,
  outputs: ReadonlyMap<string, Bundle> | null | undefined,
  rid: string,
): Bundle {
  if (!outputs) return {};
  const parts = rid.split('/');
  const id = parts.at(-1);
  if (!id) return {};
  return gather(root, outputs, parts.slice(0, -1), id, 0);
}
