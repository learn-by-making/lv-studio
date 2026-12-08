import type { BlockId, CatalogueBlockDefinition } from './catalogue.js';
import type { WorkflowNodeId } from './nodes.js';

/**
 * Returns the definition of a catalogue block unchanged. Its type parameter keeps the literal `id`,
 * so the ids of the shipped blocks form the `BlockId` union without being written a second time;
 * its parameter type makes family, role, Kürzel and help text required.
 */
export function defineBlock<Id extends string>(block: CatalogueBlockDefinition<Id>): CatalogueBlockDefinition<Id> {
  return block;
}

/**
 * A set of shipped block ids. The compiler checks the ids that go in; the set is asked with an id
 * from stored data, which can be any string (an own block, a block of a newer build).
 */
export function blockSet(ids: readonly (BlockId | WorkflowNodeId)[]): ReadonlySet<string> {
  return new Set<string>(ids);
}
