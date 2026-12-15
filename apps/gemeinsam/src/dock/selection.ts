/**
 * What was selected last: a position of the LV, the table, a Baustein (a station), a Workflow, the project
 * or a VE. The window „Eigenschaften“ shows it; with nothing selected it shows the open Workflow. The last
 * one touched wins: moving the table's cursor selects its position, standing at a station or choosing
 * a node in the Baukasten selects that Baustein, a layout's project or VE line selects that.
 *
 * It replaces none of the table's cursor (`cur`), its focus or the Baukasten's `selNode`: it only
 * records which of them was touched last. Module-level, for this session, like the shown station in
 * `workflow-tabs.tsx`.
 */
import { useSyncExternalStore } from 'react';

export type Selection =
  | { kind: 'position'; key: string }
  /** The whole table in the middle (a click in its head row): its Gliederung and columns. */
  | { kind: 'table' }
  /** The open project: its settings (the phases). */
  | { kind: 'project' }
  /** A VE (its trade): its settings (name, Kostengruppe). */
  | { kind: 've'; trade: string }
  /**
   * A Workflow as such (NE1.3): a Workflow (track) itself, `node: null` (its tab in the top bar, its name
   * in the Fahrplan), or one Workflow node of the LV-Erstellung (its row in the window „Workflow“).
   * „Eigenschaften“ shows it wherever the planner is; choosing a Baustein or a row of the LV replaces it.
   */
  | { kind: 'workflow'; track: string; node: string | null }
  /**
   * An element of the model in the IFC-Ansicht (NE8.1): the block at report id `block` of the Spur `track`,
   * the element's key in its scene. „Eigenschaften“ shows what the model says of it.
   */
  | { kind: 'ifc-element'; track: string; block: string; key: string }
  /**
   * Two or more Bausteine chosen together in the Baukasten (Umschalt-Klick, 14 Dec 2026): `ids` on the level of the
   * Workflow node `node` of track `track` (null: the top level). „Eigenschaften“ says how many and offers what the
   * Baukasten's menu offers for them („Zu einem Workflow zusammenfassen …“, „Löschen“).
   */
  | { kind: 'blocks'; track: string; node: string | null; ids: readonly string[] }
  | {
      kind: 'block';
      /** The track (Spur) the block belongs to. */
      track: string;
      /** The Workflow node it stands in; null when it is a node on the top level of the track's graph. */
      node: string | null;
      /** The block id on its own level. */
      id: string;
      /** The block's report id (`wf-x/id`). */
      reportId: string;
      /**
       * `kit`: chosen in a Baukasten that shows its settings only in „Eigenschaften“ (the
       * frame's `KitGraph onSelect`): the window shows them as the Baukasten does — every group
       * editable with its lock tick, and the block's general part (block, family, ports, removing).
       * Absent: the normal view.
       */
      view?: 'kit';
    }
  | null;

let selected: Selection = null;
const listeners = new Set<() => void>();

const same = (a: Selection, b: Selection): boolean => {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'position' && b.kind === 'position') return a.key === b.key;
  if (a.kind === 'table' || a.kind === 'project') return true;
  if (a.kind === 've' && b.kind === 've') return a.trade === b.trade;
  if (a.kind === 'workflow' && b.kind === 'workflow') return a.track === b.track && a.node === b.node;
  if (a.kind === 'ifc-element' && b.kind === 'ifc-element') return a.track === b.track && a.block === b.block && a.key === b.key;
  if (a.kind === 'blocks' && b.kind === 'blocks') return a.track === b.track && a.node === b.node && a.ids.join(' ') === b.ids.join(' ');
  return a.kind === 'block' && b.kind === 'block' && a.track === b.track && a.reportId === b.reportId && a.node === b.node && a.id === b.id && a.view === b.view;
};

/** Select a position, a Baustein or nothing; the last call wins. */
export function select(sel: Selection): void {
  if (same(sel, selected)) return;
  selected = sel;
  for (const l of listeners) l();
}

/** Follow the selection outside React (the frame shows „Eigenschaften“ for an element chosen in a drawing); returns the unsubscribe. */
export function followSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The selection now, outside React. */
export function selectionNow(): Selection {
  return selected;
}

/** The selection, redrawn when it changes. */
export function useSelection(): Selection {
  return useSyncExternalStore(
    (h) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    () => selected,
    () => selected,
  );
}
