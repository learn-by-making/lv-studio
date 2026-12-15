/**
 * What the page of the IFC-Ansicht reads (NE8.1): the model it shows, the drawing of a storey or the
 * axonometry, the colours of the elements by class or by a column of a Liste, and the facts of one
 * element for „Eigenschaften“. Pure: everything is read from the store's state and the scene; nothing
 * runs here and nothing is kept.
 *
 * The model comes from where the block gets it, in this order: a file the block still holds, the file
 * of the Ablage an IN plug hands into its model port, the file the last run named, else the model the
 * store read. A file that cannot be read is no model: the page says so.
 */
import {
  axoView,
  type AxoView,
  DEFAULT_CUT_HEIGHT,
  highlight,
  ISOMETRIC,
  keyOfId,
  planView,
  type PlanView,
  type Scene,
  type SceneElement,
} from '@lv-studio/bim-ansicht';
import { fieldsOf } from '@lv-studio/bim';
import type { SourceTable } from '@lv-studio/lv-model';
import {
  blockAt,
  type Bundle,
  INPUT_NODE_ID,
  readPlugs,
  type RunReport,
  valuesOf,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { ablageFileIn } from '../ablage.js';
import { arrivedAt } from '../arrived.js';
import { listenAt, listeTable } from '../liste-read.js';
import type { BlockFile } from '../runners.js';
import { sceneFrom } from './ifc-view.js';
import { textFrom } from './ifc-view-run.js';
import { tagged } from './typen.js';
import type { IfcViewPayload } from './ifc-view.js';

export { DEFAULT_CUT_HEIGHT as IFC_CUT_HEIGHT, ISOMETRIC as IFC_ISOMETRIC, keyOfId as ifcKeyOfId };
export type { AxoView as IfcAxoView, PlanView as IfcPlanView, Scene as IfcScene };

/** What the page needs of the store. */
export interface IfcViewSources {
  workflow: Workflow;
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>;
  runReport: RunReport | null;
  ifcSource: { name: string; text: string } | null;
}

/** The model file of the IFC-Ansicht at report id `rid`, or null when it has none. */
export function ifcViewModelOf(
  s: IfcViewSources,
  rid: string,
): { name: string; text: string } | null {
  const block = blockAt(s.workflow, rid);
  if (!block) return null;
  const held = (s.blockFiles[block.id] ?? []).at(-1);
  if (held) return { name: held.name, text: textFrom(held) };
  const fromAblage = (name: string) => {
    const f = ablageFileIn(s.workflow, s.blockFiles, name);
    return f ? { name: f.name, text: textFrom(f) } : null;
  };
  // The file an IN plug hands into the model port on the block's level.
  const level = workflowAtPath(s.workflow, rid.split('/').slice(0, -1));
  for (const c of level.connections) {
    if (c.to !== block.id || c.toPort !== 'model') continue;
    const from = level.blocks.find((b) => b.id === c.from);
    if (from?.definition !== INPUT_NODE_ID) continue;
    const plugs = readPlugs(from.config);
    const held =
      c.plug === undefined ? plugs.filter((p) => p.kind === 'model' && p.source) : [plugs[c.plug]];
    for (const p of held) {
      const f = p?.source ? fromAblage(p.source.file) : null;
      if (f) return f;
    }
  }
  // The file the last run read (a model on a wire from another Workflow names its file).
  const ran = tagged<IfcViewPayload>(
    valuesOf(s.runReport?.outputs.get(rid), 'list'),
    'ifc-ansicht',
  )[0];
  if (ran) {
    const f = fromAblage(ran.datei);
    if (f) return f;
    const atWire = valuesOf<{ name?: unknown; text?: unknown; model?: unknown }>(
      arrivedAt(s.workflow, s.runReport?.outputs, rid),
      'model',
    ).find((m) => m.name === ran.datei);
    const text =
      typeof atWire?.text === 'string'
        ? atWire.text
        : typeof atWire?.model === 'string'
          ? atWire.model
          : null;
    if (text !== null) return { name: ran.datei, text };
  }
  return s.ifcSource;
}

/** The scene of the IFC-Ansicht at `rid`: the model read once (memoised by file), or why there is none. */
export function ifcViewSceneOf(
  s: IfcViewSources,
  rid: string,
):
  | { file: string; scene: Scene }
  | { file: string | null; why: 'kein-modell' | 'nicht-lesbar'; error?: string } {
  const model = ifcViewModelOf(s, rid);
  if (!model) return { file: null, why: 'kein-modell' };
  try {
    return { file: model.name, scene: sceneFrom(model.name, model.text) };
  } catch (error) {
    return {
      file: model.name,
      why: 'nicht-lesbar',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** The floor plan of one storey (cut at the drawing height, `vorbelegt`), with what is visible and lit. */
export function ifcPlanOf(
  scene: Scene,
  storey: string,
  options: { visible?: ReadonlySet<string>; highlight?: ReadonlySet<string> } = {},
): PlanView {
  return planView(scene, storey, { cutHeight: DEFAULT_CUT_HEIGHT, ...options });
}

/** The axonometry, turned by `yaw` degrees (45 from the south-west), isometric by default. */
export function ifcAxoOf(
  scene: Scene,
  options: {
    yaw?: number;
    pitch?: number;
    visible?: ReadonlySet<string>;
    highlight?: ReadonlySet<string>;
  } = {},
): AxoView {
  return axoView(scene, {
    yaw: options.yaw ?? ISOMETRIC.yaw,
    pitch: options.pitch ?? ISOMETRIC.pitch,
    ...options,
  });
}

/* ---------------- colours ---------------- */

/** How many colours the view has; more values share the last group, „weitere“. */
export const IFC_GROUPS = 8;

export type IfcColourBy = { by: 'klasse' } | { by: 'spalte'; table: SourceTable; column: string };

export interface IfcColourGroup {
  /** 0 … IFC_GROUPS − 1: the colour's number. */
  index: number;
  /** The class (`IfcWall`) or the column's value; the last group of many is `null`: „weitere“. */
  label: string | null;
  count: number;
}

export interface IfcColouring {
  groups: IfcColourGroup[];
  /** Element key → group index. An element without a group is drawn neutral. */
  groupOf: Map<string, number>;
  /** By a column: elements the Liste names without a value in the column (missing, never a group). */
  withoutValue: number;
  /** By a column: elements the Liste does not name (no row with their GlobalId). */
  notInList: number;
  /** By a column: the Liste has no column „GlobalId“, so it can colour nothing. */
  noGlobalId: boolean;
}

function grouped(values: Map<string, string>): IfcColouring {
  const counts = new Map<string, number>();
  for (const v of values.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
  const order = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  const many = order.length > IFC_GROUPS;
  const named = many ? order.slice(0, IFC_GROUPS - 1) : order;
  const groups: IfcColourGroup[] = named.map(([label, count], index) => ({ index, label, count }));
  if (many) {
    const rest = order.slice(IFC_GROUPS - 1).reduce((n, [, c]) => n + c, 0);
    groups.push({ index: IFC_GROUPS - 1, label: null, count: rest });
  }
  const indexOf = new Map(named.map(([label], i) => [label, i]));
  const groupOf = new Map<string, number>();
  for (const [key, v] of values) groupOf.set(key, indexOf.get(v) ?? IFC_GROUPS - 1);
  return { groups, groupOf, withoutValue: 0, notInList: 0, noGlobalId: false };
}

/** The colours of the scene's elements: by IFC class, or by the value a Liste's column gives each GlobalId. */
export function ifcColouring(scene: Scene, how: IfcColourBy): IfcColouring {
  if (how.by === 'klasse') {
    return grouped(new Map(scene.elements.map((e) => [e.key, e.classLabel])));
  }
  const header = how.table.header.map((h) => h.trim());
  const gid = header.findIndex((h) => /^global\s*-?id$/i.test(h));
  const col = header.indexOf(how.column.trim());
  if (gid < 0 || col < 0) {
    return { groups: [], groupOf: new Map(), withoutValue: 0, notInList: 0, noGlobalId: gid < 0 };
  }
  const byGid = new Map<string, string>();
  for (const row of how.table.rows) {
    const id = (row[gid] ?? '').trim();
    if (id !== '' && !byGid.has(id)) byGid.set(id, (row[col] ?? '').trim());
  }
  const values = new Map<string, string>();
  let withoutValue = 0;
  let notInList = 0;
  for (const e of scene.elements) {
    if (!byGid.has(e.globalId)) {
      notInList += 1;
      continue;
    }
    const v = byGid.get(e.globalId) ?? '';
    if (v === '') withoutValue += 1;
    else values.set(e.key, v);
  }
  return { ...grouped(values), withoutValue, notInList };
}

/** The Listen that arrived at the block's `list` input in the last run, as tables with their line. */
export function ifcViewListsOf(
  root: Workflow,
  report: RunReport | null,
  rid: string,
): { note: string; table: SourceTable }[] {
  const arrived: Bundle = arrivedAt(root, report?.outputs, rid);
  return listenAt(arrived).map((l) => ({ note: l.note, table: listeTable(l) }));
}

/**
 * What the last run lit up in the view: the GlobalIds the findings and the Listen at the block's inputs
 * named (the run's `hervorhebungen`, each source with where its GlobalIds went), as keys of the scene.
 */
export function ifcViewLitOf(
  scene: Scene,
  report: RunReport | null,
  rid: string,
): { keys: Set<string>; sources: IfcViewPayload['hervorhebungen'] } {
  const ran = tagged<IfcViewPayload>(valuesOf(report?.outputs.get(rid), 'list'), 'ifc-ansicht')[0];
  const sources = ran?.hervorhebungen ?? [];
  const ids = sources.flatMap((h) => [...h.drawn, ...h.notDrawable.map((n) => n.globalId)]);
  return { keys: highlight(scene, ids).keys, sources };
}

/* ---------------- one element ---------------- */

export interface IfcElementFacts {
  key: string;
  name: string;
  classLabel: string;
  storey: string;
  globalId: string;
  /** `exakt`, `nicht-exakt`, `ohne-geometrie`. */
  status: SceneElement['status'];
  /** Why it is not drawn exactly; `''` when it is. */
  reason: string;
  /** Every value the model gives it, grouped as the takeoff groups them (Attribut, Kontext, Eigenschaft, Menge). */
  fields: { group: string; label: string; value: string }[];
}

/** The facts of one element of the scene, read from the model; null when the key names none. */
export function ifcElementFacts(scene: Scene, key: string): IfcElementFacts | null {
  const e = scene.byKey.get(keyOfId(key)) ?? scene.byKey.get(key);
  if (!e) return null;
  const read = scene.reads.get(e.stepId);
  const fields = read
    ? fieldsOf([read]).map((f) => ({
        group: f.group,
        label: f.label,
        value: read.values.get(f.key) ?? '',
      }))
    : [];
  return {
    key: e.key,
    name: e.name,
    classLabel: e.classLabel,
    storey: e.storey,
    globalId: e.globalId,
    status: e.status,
    reason: e.reason,
    fields,
  };
}
