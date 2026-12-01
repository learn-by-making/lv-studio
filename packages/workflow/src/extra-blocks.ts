import type { BlockDefinition } from './catalogue.js';

/**
 * The hook through which catalogue lookups also find blocks that are not in
 * the shipped catalogue — the planner's own blocks (decision 0043).
 *
 * This package knows nothing about them: the app registers one source
 * (`@lv-studio/eigene-bausteine` via app-state), and `blockById()` asks it
 * after the shipped catalogue. Shipped ids always win, so a registered source
 * can never shadow a first-party block. Because `connectionProblem()`,
 * `runWorkflow()` and every app go through `blockById()`, an own block
 * connects, runs and is explained like any other — there is no second path.
 */
export interface ExtraCatalogue {
  /** The block for a catalogue id, or undefined when the source does not know it. */
  find: (id: string) => BlockDefinition | undefined;
  /** Every block the source offers, for the catalogue section „Eigene Bausteine". */
  alle: () => readonly BlockDefinition[];
}

let quelle: ExtraCatalogue | null = null;

/** Register (or with `null` remove) the one additional source. */
export function setExtraCatalogue(k: ExtraCatalogue | null): void {
  quelle = k;
}

/** Lookup in the registered source only. */
export function extraBlock(id: string): BlockDefinition | undefined {
  return quelle?.find(id);
}

/** The blocks of the registered source („Eigene Bausteine"). Empty without one. */
export function extraBlocks(): readonly BlockDefinition[] {
  return quelle?.alle() ?? [];
}
