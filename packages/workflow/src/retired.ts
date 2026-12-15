import type { BlockPhase, BlockStatus } from './catalogue.js';
import { blockById } from './catalogue.js';
import { allBlocks } from './nesting.js';
import type { Workflow } from './workflow.js';
import { WORKFLOW_KINDS, type WorkflowKind, type WorkflowKindDefinition, workflowKindOf } from './workflow-kinds.js';

/**
 * Retired Bausteine and workflow kinds.
 *
 * Retired means: not offered and not in a new project. A project that has one keeps it, and
 * it runs exactly as before — the mark changes no stored value and no run. Every list that offers
 * blocks or kinds asks `blockOffered` (`block-status.ts`) / `kindOffered`; every path that adds a
 * new instance asks `retiredRefusal` / `kindRetiredRefusal` and shows the reason it returns. Unlike `replacedBy`
 * there is no successor block: the work moved into the configuration of services or is a normal
 * position.
 */

/** What retires a block or a kind: the reason in plain German, as the planner reads it. */
export interface Retirement {
  reason: string;
}

/** The words the screens write beside a retired block or kind (a sign and a word, never colour alone). */
export const RETIRED_WORD = 'wird nicht mehr angeboten';

type RetirableBlock = {
  name: string;
  status: BlockStatus;
  retiredReason?: string | undefined;
  replacedBy?: string | undefined;
};

/** The definition behind a catalogue id, or the definition itself. */
function resolve(definition: string | RetirableBlock): RetirableBlock | undefined {
  return typeof definition === 'string' ? blockById(definition) : definition;
}

/** The retirement of the block `definition` (a catalogue id or a definition), or null when it is offered or unknown. */
export function blockRetirement(definition: string | RetirableBlock): Retirement | null {
  const def = resolve(definition);
  return def?.status === 'retired' && def.retiredReason !== undefined ? { reason: def.retiredReason } : null;
}

/**
 * Why a new block of `definition` cannot be added, in German, or null when it may be. Asked by every
 * path that adds a new instance (store, Baukasten, create dialog). A block already in the graph is
 * not added, so it keeps running.
 */
export function retiredRefusal(definition: string | RetirableBlock): string | null {
  const def = resolve(definition);
  // An old entry another block or a Werkzeug took over (NE16.9): not added anew, its successor named.
  if (def?.replacedBy !== undefined) return `„${def.name}“ ${RETIRED_WORD}: ${replacedSentence(def.replacedBy)}`;
  const retirement = def ? blockRetirement(def) : null;
  if (!def || !retirement) return null;
  return `„${def.name}“ ${RETIRED_WORD}: ${retirement.reason}`;
}

/** „Ersetzt durch …“: the successor by its name; a Werkzeug of the right rail is said as such. */
function replacedSentence(successor: string): string {
  const def = blockById(successor);
  const name = def?.name ?? successor;
  return def?.status === 'retired' ? `Das macht jetzt das Werkzeug „${name}“ in der rechten Leiste.` : `Das macht jetzt der Baustein „${name}“.`;
}

/** Is this workflow kind offered (the dialog „+ Workflow“, a new project)? */
export function kindOffered(def: Pick<WorkflowKindDefinition, 'retired'>): boolean {
  return def.retired === undefined;
}

/** The kinds the dialog „+ Workflow“ offers, in their order. */
export function offeredWorkflowKinds(): WorkflowKindDefinition[] {
  return WORKFLOW_KINDS.filter(kindOffered);
}

/** Why a new Workflow node of `kind` cannot be added, in German, or null when it may be. */
export function kindRetiredRefusal(kind: WorkflowKind): string | null {
  const def = WORKFLOW_KINDS.find((k) => k.kind === kind);
  if (!def?.retired) return null;
  return `„${def.label}“ ${RETIRED_WORD}: ${def.retired.reason}`;
}

/**
 * Does the graph hold, on any level, a block of a catalogue phase (`uebergeordnet`), or a Workflow
 * node of `kind`? The pages and Fahrplan steps of a retired phase stand only where it does.
 */
export function graphHasPhase(workflow: Workflow, phase: BlockPhase, kind?: WorkflowKind): boolean {
  return allBlocks(workflow).some(
    (f) => blockById(f.block.definition)?.phase === phase || (kind !== undefined && workflowKindOf(f.block) === kind),
  );
}
