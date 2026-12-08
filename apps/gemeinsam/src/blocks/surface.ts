import type { BlockId } from '@lv-studio/workflow';
import type { SourceKind } from '../motor.js';
// Type only: pages.tsx reaches this folder at run time through dock/, so a value import would close a cycle.
import type { PageId } from '../pages.js';

/**
 * Where a built-in block meets the planner on the screen, beside its definition in the engine
 * (`packages/workflow/src/blocks/<id>.ts`) and its behaviour in app-state
 * (`packages/app-state/src/blocks/<id>.ts`). One record per block, in a file named by its id; a
 * field left out means the block has no such place, and its settings stay in the node's window.
 * Data only: ids and file types. The words and the drawing are the layout's.
 */
export interface BlockSurface {
  /**
   * The shared page that holds the block's values (`PAGES` in pages.tsx), read by `pageForBlock`.
   * Without it the block's values are only on a per-layout page, or it has none.
   */
  readonly page?: PageId;
  /**
   * The stations of a workflow that show the block's page, read by
   * `stationForBlock`: the first that the open Spur's phase has wins. Without one the block has no
   * page in that phase; its settings stay in the Baukasten.
   */
  readonly stations?: readonly string[];
  /**
   * The block takes entries of the Vorlagenbibliothek of the Eigene Einstellungen (config
   * `eintraege`): its settings offer the library's entries to tick (`TemplateChoice`, KA2.7).
   */
  readonly templates?: true;
  /**
   * A file the block reads directly at its node: the sources go through the one import
   * (`importFile`, with `source`), the others into the block (`loadIntoBlock`). `accept` lists the
   * file types as the block's page offers them; `replace` says whether a new file replaces the one
   * the block holds. A block whose file needs more (a bidder for an offer) is loaded on its page,
   * so it has none here.
   */
  readonly fileLoad?: {
    readonly accept: string;
    readonly source?: SourceKind;
    readonly replace?: boolean;
  };
}

/** A surface record with the id of the block it belongs to, so the index can check its key. */
export interface DefinedSurface<Id extends BlockId = BlockId> extends BlockSurface {
  readonly id: Id;
}

/** The surface of the built-in block `id`. The type parameter keeps the literal id. */
export function defineSurface<Id extends BlockId>(id: Id, surface: BlockSurface): DefinedSurface<Id> {
  return { id, ...surface };
}
