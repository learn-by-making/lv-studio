/**
 * The manual layer of every LV block (NE10, ND2: every LV block is a Hauptbaustein, a Teil-LV too).
 *
 * The main LV (`mainLvBlock`) keeps its layer in the project's own LV fields (`titles`, `positions`,
 * `outlineTexts`, `history`, `manualHistory`), as it always did. Every other LV block keeps its layer in
 * `Project.lvLayers`, by its report id (`wf-x/id`), never by kind.
 *
 * While the planner works in a Teil-LV, its layer is **held**: it stands in the project's own LV
 * fields, so every edit of the LV, its undo and its conflicts work on it unchanged, and the main LV's
 * layer waits among the `lvLayers` (`Project.lvHeld` says which is which). A written project is never
 * held (`releaseLvLayer`), and a run works on the released project.
 *
 * Pure: no store, no DOM.
 */
import type { LvLayer, Project } from '@lv-studio/lv-model';

/** The LV fields of a project as a layer of `block`. */
function topAsLayer(project: Project, block: string): LvLayer {
  return {
    block,
    titles: project.titles,
    ...(project.outlineTexts && project.outlineTexts.length > 0
      ? { outlineTexts: project.outlineTexts }
      : {}),
    positions: project.positions,
    history: project.history,
    manualHistory: project.manualHistory,
  };
}

/** The project with a layer in its LV fields (a layer without an undo stack starts with an empty one). */
function layerOnTop(project: Project, layer: LvLayer | undefined): Project {
  const { outlineTexts: _texts, ...rest } = project;
  return {
    ...rest,
    titles: layer?.titles ?? [],
    positions: layer?.positions ?? [],
    ...(layer?.outlineTexts && layer.outlineTexts.length > 0
      ? { outlineTexts: layer.outlineTexts }
      : {}),
    history: layer?.history ?? { undo: [], redo: [] },
    manualHistory: layer?.manualHistory ?? [],
  };
}

/** The layers with `layer` in place of the one of its block (or added). */
function withLayerIn(layers: readonly LvLayer[] | undefined, layer: LvLayer): LvLayer[] {
  const list = [...(layers ?? [])];
  const at = list.findIndex((l) => l.block === layer.block);
  if (at >= 0) list[at] = layer;
  else list.push(layer);
  return list;
}

/** The project with its `lvLayers` set; none: the field goes. */
function withLayers(project: Project, layers: LvLayer[]): Project {
  const { lvLayers: _before, ...rest } = project;
  return layers.length > 0 ? { ...rest, lvLayers: layers } : rest;
}

/** The report id of the LV block whose layer stands in the project's LV fields: the held one, else the main LV. */
export function lvBlockOnTop(project: Project, mainRid: string | null): string | null {
  return project.lvHeld?.block ?? mainRid;
}

/**
 * The project as it is written: the main LV's layer in its LV fields, every other one among the
 * `lvLayers`. A project that holds no Teil-LV comes back unchanged.
 */
export function releaseLvLayer(project: Project): Project {
  const held = project.lvHeld;
  if (!held) return project;
  const main = project.lvLayers?.find((l) => l.block === held.main);
  const rest = (project.lvLayers ?? []).filter((l) => l.block !== held.main);
  const { lvHeld: _held, ...without } = project;
  const back = layerOnTop(without, main);
  return withLayers(back, withLayerIn(rest, topAsLayer(project, held.block)));
}

/**
 * The project with the layer of LV block `block` in its LV fields, so the planner works in it. The main
 * LV (`mainRid`) or no main LV: the released project. A block without a layer yet starts with an empty
 * one (the first run fills it).
 */
export function holdLvLayer(project: Project, block: string, mainRid: string | null): Project {
  const released = releaseLvLayer(project);
  if (mainRid === null || block === mainRid) return released;
  const layer = released.lvLayers?.find((l) => l.block === block);
  const rest = (released.lvLayers ?? []).filter((l) => l.block !== block);
  const parked = withLayerIn(rest, topAsLayer(released, mainRid));
  return { ...withLayers(layerOnTop(released, layer), parked), lvHeld: { block, main: mainRid } };
}

/**
 * The layer of LV block `block` as the planner has it now: from the project's LV fields when it
 * stands there (held, or the main LV), else from `lvLayers`; null when it has none yet.
 */
export function lvLayerOf(project: Project, block: string, mainRid: string | null): LvLayer | null {
  if (lvBlockOnTop(project, mainRid) === block) return topAsLayer(project, block);
  return project.lvLayers?.find((l) => l.block === block) ?? null;
}

/**
 * A run's LV for a block that is not the main LV, kept as its layer (its undo stack and record stay):
 * in the LV fields when it is held there, else among the `lvLayers`. The main LV's is never written
 * here: the run writes it into the project itself.
 */
export function storeLvLayer(
  project: Project,
  lv: Pick<LvLayer, 'block' | 'titles' | 'positions' | 'outlineTexts'>,
  mainRid: string | null,
): Project {
  if (lv.block === mainRid) return project;
  const texts =
    lv.outlineTexts && lv.outlineTexts.length > 0 ? { outlineTexts: lv.outlineTexts } : {};
  if (project.lvHeld?.block === lv.block) {
    const { outlineTexts: _t, ...rest } = project;
    return { ...rest, titles: lv.titles, positions: lv.positions, ...texts };
  }
  const old = project.lvLayers?.find((l) => l.block === lv.block);
  const layer: LvLayer = {
    block: lv.block,
    titles: lv.titles,
    ...texts,
    positions: lv.positions,
    ...(old?.history ? { history: old.history } : {}),
    ...(old?.manualHistory ? { manualHistory: old.manualHistory } : {}),
  };
  return withLayers(project, withLayerIn(project.lvLayers, layer));
}
