import { type ElementFilter, type ElementRead, selectElements, typeLabel } from '@lv-studio/bim';
import type { Scene, SceneElement } from './scene.js';

/**
 * What is selected, what is visible, what lights up.
 *
 * The selection does not judge anything itself: class and storey become a
 * pre-pick of types and a `ctx:geschoss` criterion, property criteria are the
 * takeoff's own `ElementFilter`s, and `selectElements()` from modules/bim
 * decides — with its three verdicts. An element without a storey is therefore
 * „unklar", not „nein", exactly as in a list (docs/invariants.md, „A missing value is
 * not a no").
 */

export interface SceneCriteria {
  /** IFC classes, upper case (`IFCWALL`). Empty or absent: every class. */
  classes?: readonly string[];
  /** Storey names as `SceneElement.storey` gives them. Empty or absent: every storey. */
  storeys?: readonly string[];
  /** Property criteria, keyed like the takeoff (`pset:…`, `attr:…`, `ctx:…`). */
  filters?: readonly ElementFilter[];
  /** Take elements along that a criterion could not judge. Off by default. */
  includeUnclear?: boolean;
}

export interface SceneSelection {
  /** Element keys in the selection, in file order. */
  keys: string[];
  /** Their GlobalIds, once each — the list other modules use. */
  globalIds: string[];
  /** Candidates after the class pre-pick. */
  total: number;
  excluded: number;
  unclear: number;
  unclearBy: { field: string; count: number }[];
  /** „IfcWall: Geschoss ist EG und FireRating ist F90". */
  sentence: string;
  /** Selected, but not drawn exactly — the view must say so rather than show nothing. */
  notDrawable: { key: string; globalId: string; classLabel: string; reason: string }[];
}

export function selectInScene(scene: Scene, criteria: SceneCriteria = {}): SceneSelection {
  const classes = new Set((criteria.classes ?? []).map((c) => c.toUpperCase()));
  const candidates = scene.elements.filter((e) => classes.size === 0 || classes.has(e.ifcClass));

  const byStep = new Map<number, SceneElement>();
  const reads: ElementRead[] = [];
  for (const e of candidates) {
    byStep.set(e.stepId, e);
    // Every product's type was read when the scene was built; an element
    // without a read would be a bug, and still must not vanish silently.
    reads.push(scene.reads.get(e.stepId) ?? { id: e.stepId, values: new Map() });
  }

  const filters: ElementFilter[] = [...(criteria.filters ?? [])];
  if (criteria.storeys && criteria.storeys.length > 0) {
    filters.push({ field: 'ctx:geschoss', operator: 'ist', values: [...criteria.storeys] });
  }

  const selection = selectElements(reads, filters, {
    includeUnclear: criteria.includeUnclear === true,
  });
  const kept = selection.kept
    .map((read) => byStep.get(read.id))
    .filter((e): e is SceneElement => e !== undefined);

  const classWords = [...classes].map(typeLabel).join(', ');
  return {
    keys: kept.map((e) => e.key),
    globalIds: [...new Set(kept.map((e) => e.globalId).filter((g) => g !== ''))],
    total: selection.total,
    excluded: selection.excluded,
    unclear: selection.unclear,
    unclearBy: selection.unclearBy,
    sentence: classWords === '' ? selection.sentence : `${classWords}: ${selection.sentence}`,
    notDrawable: kept
      .filter((e) => e.status !== 'exakt')
      .map((e) => ({
        key: e.key,
        globalId: e.globalId,
        classLabel: e.classLabel,
        reason: e.reason,
      })),
  };
}

export interface ViewState {
  /** Keys a selection let through; `null`/absent = everything. */
  selected?: readonly string[] | null;
  /** „Isolieren": only these, when non-empty. */
  isolated?: readonly string[] | null;
  /** „Ausblenden": never these. */
  hidden?: readonly string[];
}

/** The keys a view should draw, in the order: selection, isolate, hide. */
export function visibleKeys(scene: Scene, state: ViewState = {}): Set<string> {
  const selected = state.selected == null ? null : new Set(state.selected);
  const isolated = state.isolated && state.isolated.length > 0 ? new Set(state.isolated) : null;
  const hidden = new Set(state.hidden ?? []);
  const out = new Set<string>();
  for (const e of scene.elements) {
    if (selected && !selected.has(e.key)) continue;
    if (isolated && !isolated.has(e.key)) continue;
    if (hidden.has(e.key)) continue;
    out.add(e.key);
  }
  return out;
}

/** Keys of every element of the given classes — for „Räume ausblenden" and the like. */
export function keysOfClasses(scene: Scene, classes: readonly string[]): string[] {
  const wanted = new Set(classes.map((c) => c.toUpperCase()));
  return scene.elements.filter((e) => wanted.has(e.ifcClass)).map((e) => e.key);
}

export interface Highlight {
  /** Keys to light up in a view. */
  keys: Set<string>;
  /** GlobalIds that are drawn exactly. */
  drawn: string[];
  /** In the model, but not drawn exactly — with the reason, so a finding never points at nothing. */
  notDrawable: { globalId: string; classLabel: string; reason: string; box: boolean }[];
  /** Not a product of this model at all (e.g. a finding from another file version). */
  unknown: string[];
}

/**
 * GlobalIds in, keys out — for a BIM-Prüfung finding or the rows of an
 * Informationsauswertung. Every GlobalId lands in exactly one of the three
 * lists, so „highlighted 3 of 5" can always say where the other two went.
 */
export function highlight(scene: Scene, globalIds: Iterable<string>): Highlight {
  const keys = new Set<string>();
  const drawn: string[] = [];
  const notDrawable: Highlight['notDrawable'] = [];
  const unknown: string[] = [];
  for (const globalId of new Set(globalIds)) {
    const found = scene.byGlobalId.get(globalId);
    if (!found) {
      unknown.push(globalId);
      continue;
    }
    let anyExact = false;
    for (const key of found) {
      keys.add(key);
      const e = scene.byKey.get(key) as SceneElement;
      if (e.status === 'exakt') anyExact = true;
      else
        notDrawable.push({
          globalId,
          classLabel: e.classLabel,
          reason: e.reason,
          box: e.box !== null,
        });
    }
    if (anyExact) drawn.push(globalId);
  }
  return { keys, drawn, notDrawable, unknown };
}

/** Keys back to GlobalIds, once each, without the empty ones. */
export function globalIdsOf(scene: Scene, keys: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const key of keys) {
    const gid = scene.byKey.get(key)?.globalId;
    if (gid) out.add(gid);
  }
  return [...out];
}

/** The element a hit-test id (`key/prism/face`) belongs to. */
export function keyOfId(id: string): string {
  const slash = id.indexOf('/');
  return slash < 0 ? id : id.slice(0, slash);
}
